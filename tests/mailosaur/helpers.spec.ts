import { test, expect } from "@playwright/test";
import type { Message } from "mailosaur/models";
import { MailosaurUtil } from "../../src/support/mailosaur";

// Pure helpers against a recorded-shape message: no API key, no network.
const util = new MailosaurUtil({ apiKey: "unit", serverId: "abc123" });

const msg = {
  id: "m1",
  type: "Email",
  subject: "Reset your password",
  from: [{ name: "Support", email: "no-reply@example.com" }],
  to: [{ name: "", email: "reset-x@abc123.mailosaur.net" }],
  cc: [{ email: "cc@abc123.mailosaur.net" }],
  html: {
    body: "<style>p{}</style><p>Hi&nbsp;there, your code is <b>482913</b>.</p><a href='https://app.test/reset?token=t0k&u=1'>Reset password</a><img src='https://cdn.test/logo.png' alt=''>",
    links: [{ href: "https://app.test/reset?token=t0k&u=1", text: "Reset password" }, { href: "mailto:help@example.com", text: "Help" }],
    codes: [{ value: "482913" }],
    images: [{ src: "https://cdn.test/logo.png", alt: "" }],
  },
  text: { body: "Hi there, your code is 482913. Order #7781", links: [{ href: "https://app.test/reset?token=t0k&u=1", text: "" }] },
  attachments: [{ id: "a1", fileName: "invoice.pdf", contentType: "application/pdf", length: 10 }],
  metadata: { ehlo: "", headers: [{ field: "List-Unsubscribe", value: "<mailto:u@example.com>" }] },
} as unknown as Message;

test.describe("MailosaurUtil helpers", () => {
  test("addresses are unique and on the inbox domain", () => {
    const [a, b] = util.newAddresses(2, "Sign Up!");
    expect(a).not.toBe(b);
    expect(a).toMatch(/^sign-up--[a-z0-9]+@abc123\.mailosaur\.net$/);
    expect(util.isInboxAddress(a)).toBe(true);
    expect(util.isInboxAddress("x@gmail.com")).toBe(false);
  });

  test("custom domain from options", () => {
    const u = new MailosaurUtil({ apiKey: "k", serverId: "s", domain: "qa.example.com" });
    expect(u.newAddress()).toMatch(/@qa\.example\.com$/);
  });

  test("missing env gives a clear error", () => {
    const saved = { k: process.env.MAILOSAUR_API_KEY, s: process.env.MAILOSAUR_SERVER_ID };
    delete process.env.MAILOSAUR_API_KEY;
    expect(() => new MailosaurUtil()).toThrow("MAILOSAUR_API_KEY is not set.");
    if (saved.k) process.env.MAILOSAUR_API_KEY = saved.k;
    if (saved.s) process.env.MAILOSAUR_SERVER_ID = saved.s;
  });

  test("addresses and headers", () => {
    expect(util.fromAddress(msg)).toBe("no-reply@example.com");
    expect(util.fromName(msg)).toBe("Support");
    expect(util.toAddresses(msg)).toEqual(["reset-x@abc123.mailosaur.net"]);
    expect(util.ccAddresses(msg)).toEqual(["cc@abc123.mailosaur.net"]);
    expect(util.header(msg, "list-unsubscribe")).toBe("<mailto:u@example.com>");
    expect(util.headers(msg)).toHaveProperty("List-Unsubscribe");
  });

  test("links: de-duplicated, matched by text or href, params", () => {
    expect(util.links(msg)).toHaveLength(2);
    expect(util.link(msg, "reset password")).toBe("https://app.test/reset?token=t0k&u=1");
    expect(util.link(msg, /token=/)).toContain("/reset");
    expect(util.linkParam(msg, "Reset", "token")).toBe("t0k");
    expect(() => util.link(msg, "Unsubscribe")).toThrow(/No link matching .* Links:/);
  });

  test("codes and extraction", () => {
    expect(util.codes(msg)).toEqual(["482913"]);
    expect(util.code(msg)).toBe("482913");
    const noCodes = { ...msg, html: { ...msg.html, codes: [] }, text: { body: "Use 1234 to sign in" } } as Message;
    expect(util.code(noCodes)).toBe("1234");
    expect(util.extract(msg, /Order #(\d+)/)).toBe("7781");
  });

  test("plain text strips tags and styles when there is no text part", () => {
    const htmlOnly = { ...msg, text: undefined } as Message;
    expect(util.plainText(htmlOnly)).toBe("Hi there, your code is 482913 . Reset password");
  });

  test("images and attachments", () => {
    expect(util.imagesMissingAlt(msg)).toEqual(["https://cdn.test/logo.png"]);
    expect(util.attachmentNames(msg)).toEqual(["invoice.pdf"]);
  });

  test("purgeInbox refuses without the opt-in", async () => {
    delete process.env.MAILOSAUR_ALLOW_PURGE;
    await expect(util.purgeInbox()).rejects.toThrow(/MAILOSAUR_ALLOW_PURGE/);
  });

  test("render puts the HTML body in a page", async ({ page }) => {
    await util.render(page, msg);
    await expect(page.getByRole("link", { name: "Reset password" })).toHaveAttribute("href", /token=t0k/);
  });
});
