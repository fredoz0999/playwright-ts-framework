import { test, expect } from "@playwright/test";
import type { Message } from "mailosaur/models";
import { MailosaurUtil, describeMailosaurError } from "../../src/support/mailosaur";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Scenario helpers on recorded-shape messages: no API key, no network.
const util = new MailosaurUtil({ apiKey: "unit", serverId: "abc123" });
const me = "user-1@abc123.mailosaur.net";

const base = (over: Partial<Record<string, unknown>> = {}) =>
  ({
    id: "m1",
    type: "Email",
    subject: "Your order #10442 has shipped",
    received: "2026-12-11T15:00:03.000Z",
    from: [{ name: "Shop", email: "orders@shop.example.com" }],
    to: [{ email: "someone@shop.example.com" }],
    cc: [],
    bcc: [],
    html: {
      body:
        `<p>Hi Ana, order 10442 ships on Dec 12, 2026 at 3:15 PM.</p>` +
        `<a href="https://www.shop.example.com/track?id=10442&utm_source=email&utm_campaign=ship">Track</a>` +
        `<a href="https://www.shop.example.com/unsubscribe?u=1">Unsubscribe</a>` +
        `<img src="https://cdn.shop.example.com/logo.png" alt="Shop">` +
        `<img src="https://t.shop.example.com/open.gif?u=1" width="1" height="1" alt="">` +
        `<img src="cid:hero@shop" alt="Hero">`,
      links: [
        { href: "https://www.shop.example.com/track?id=10442&utm_source=email&utm_campaign=ship", text: "Track" },
        { href: "https://www.shop.example.com/unsubscribe?u=1", text: "Unsubscribe" },
      ],
      images: [
        { src: "https://cdn.shop.example.com/logo.png", alt: "Shop" },
        { src: "https://t.shop.example.com/open.gif?u=1", alt: "" },
        { src: "cid:hero@shop", alt: "Hero" },
      ],
      codes: [],
    },
    text: { body: "Hi Ana, order 10442 ships on Dec 12, 2026 at 3:15 PM. Track: https://www.shop.example.com/track?id=10442", links: [] },
    attachments: [
      { id: "a1", fileName: "invoice.pdf", contentType: "application/pdf", length: 2048 },
      { id: "a2", fileName: "hero.png", contentType: "image/png", length: 900, contentId: "hero@shop" },
    ],
    metadata: {
      ehlo: "mx.shop.example.com",
      mailFrom: "bounce+abc@mail.shop.example.com",
      rcptTo: [{ email: me }],
      headers: [
        { field: "Reply-To", value: "Shop Support <support@shop.example.com>" },
        { field: "List-Unsubscribe", value: "<https://www.shop.example.com/u/1>, <mailto:unsub@shop.example.com>" },
        { field: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" },
      ],
    },
    ...over,
  }) as unknown as Message;

test.describe("Recipients and envelope", () => {
  test("BCC: on the envelope, not in To/Cc", () => {
    const m = base();
    expect(util.envelopeRecipients(m)).toEqual([me]);
    expect(util.wasBcc(m, me)).toBe(true);
    expect(util.wasBcc(m, "someone@shop.example.com")).toBe(false);
  });

  test("Reply-To and envelope sender", () => {
    const m = base();
    expect(util.replyTo(m)).toBe("support@shop.example.com");
    expect(util.envelopeFrom(m)).toBe("bounce+abc@mail.shop.example.com");
    expect(util.replyTo(base({ metadata: { ehlo: "", headers: [{ field: "Reply-To", value: "a@b.com" }] } }))).toBe("a@b.com");
  });

  test("type and received time", () => {
    expect(util.isSms(base())).toBe(false);
    expect(util.isSms(base({ type: "SMS" }))).toBe(true);
    expect(util.receivedAt(base()).toISOString()).toBe("2026-12-11T15:00:03.000Z");
    expect(util.latencyMs(base(), new Date("2026-12-11T15:00:00.000Z"))).toBe(3000);
  });
});

test.describe("Unsubscribe", () => {
  test("header URLs, mailto, one-click and body link", () => {
    expect(util.unsubscribe(base())).toEqual({
      header: "<https://www.shop.example.com/u/1>, <mailto:unsub@shop.example.com>",
      urls: ["https://www.shop.example.com/u/1"],
      mailtos: ["mailto:unsub@shop.example.com"],
      oneClick: true,
      bodyLink: "https://www.shop.example.com/unsubscribe?u=1",
    });
  });

  test("none present", () => {
    const m = base({ metadata: { ehlo: "", headers: [] }, html: { body: "<p>x</p>", links: [] } });
    expect(util.unsubscribe(m)).toMatchObject({ header: undefined, urls: [], oneClick: false, bodyLink: undefined });
  });
});

test.describe("Links", () => {
  test("by host and UTM params", () => {
    expect(Object.keys(util.linksByHost(base()))).toEqual(["www.shop.example.com"]);
    expect(util.utm(util.link(base(), "Track"))).toEqual({ utm_source: "email", utm_campaign: "ship" });
  });

  test("unsafe links: http, internal hosts, empty, not allowed", () => {
    const m = base({
      html: {
        body: "",
        links: [
          { href: "http://www.shop.example.com/a", text: "a" },
          { href: "https://localhost:3000/reset", text: "b" },
          { href: "https://10.1.2.3/x", text: "c" },
          { href: "#", text: "Click here" },
          { href: "https://evil.example.net/x", text: "d" },
          { href: "mailto:help@shop.example.com", text: "e" },
        ],
      },
      text: { body: "", links: [] },
    });
    const reasons = util.unsafeLinks(m, ["shop.example.com"]).map((u) => u.reason);
    expect(reasons).toEqual(
      expect.arrayContaining(["not https", "internal host", 'empty link "Click here"', "host evil.example.net not allowed"]),
    );
    expect(reasons.filter((r) => r === "internal host")).toHaveLength(2);
  });
});

test.describe("Images and attachments", () => {
  test("tracking pixels", () => {
    expect(util.trackingPixels(base())).toEqual(["https://t.shop.example.com/open.gif?u=1"]);
  });

  test("inline cid images are not real attachments", () => {
    const info = util.attachmentInfo(base());
    expect(info.find((a) => a.fileName === "hero.png")?.inline).toBe(true);
    expect(util.realAttachments(base()).map((a) => a.fileName)).toEqual(["invoice.pdf"]);
  });

  test("outgoing attachments from file and buffer", () => {
    const f = path.join(os.tmpdir(), "mailkit-unit.csv");
    fs.writeFileSync(f, "a,b\n1,2\n");
    expect(util.fileAttachment(f)).toEqual({ fileName: "mailkit-unit.csv", contentType: "text/csv", content: Buffer.from("a,b\n1,2\n").toString("base64") });
    expect(util.bufferAttachment("x.bin", "hi").contentType).toBe("application/octet-stream");
  });
});

test.describe("Template checks", () => {
  test("clean email has no issues (pixel without alt is allowed)", () => {
    expect(util.templateIssues(base(), { allowedHosts: ["shop.example.com"], requireUnsubscribe: true })).toEqual([]);
  });

  test("catches placeholders, bad merges, missing parts and size", () => {
    const m = base({
      subject: "",
      html: {
        body: `<p>Hi {{first_name}}, your total is $NaN. Ref %ORDER_ID% for *|FNAME|*</p>${"x".repeat(103_000)}`,
        links: [{ href: "https://www.shop.example.com/o/undefined", text: "View" }],
        images: [{ src: "https://cdn.shop.example.com/hero.png", alt: "" }],
      },
      text: undefined,
      metadata: { ehlo: "", headers: [] },
    });
    const issues = util.templateIssues(m, { requireUnsubscribe: true }).join("\n");
    for (const s of ["{{first_name}}", "NaN", "%ORDER_ID%", "*|FNAME|*", "link has a bad merge value", "empty subject", "no text/plain part", "Gmail clips", "image without alt", "no List-Unsubscribe"]) {
      expect(issues).toContain(s);
    }
  });

  test("extra placeholder patterns", () => {
    const m = base({ text: { body: "Dear <<NAME>>", links: [] } });
    expect(util.templateIssues(m, { placeholders: [/<<[A-Z]+>>/] }).join()).toContain("<<NAME>>");
  });

  test("stableText removes per-send values for snapshots", () => {
    expect(util.stableText(base())).toBe("Hi Ana, order <n> ships on <date> at <time>. Track: <url>");
  });
});

test.describe("Errors", () => {
  test("describeMailosaurError adds a hint per status", () => {
    expect(describeMailosaurError({ message: "Request failed", httpStatusCode: 401 })).toContain("check MAILOSAUR_API_KEY");
    expect(describeMailosaurError({ message: "x", httpStatusCode: 404 })).toContain("MAILOSAUR_SERVER_ID");
    expect(describeMailosaurError(new Error("plain"))).toBe("plain");
  });

  test("addressFor and generatedAddress", () => {
    expect(util.addressFor("order-1")).toBe("order-1@abc123.mailosaur.net");
    expect(util.generatedAddress()).toMatch(/@abc123\.mailosaur\.net$/);
  });
});
