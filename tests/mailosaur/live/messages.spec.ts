import { test, expect } from "../../../src/fixtures/test";
import { requireKey, sampleHtml } from "./_live";

// Messages API end to end, using messages created in your inbox (send: false — nothing leaves Mailosaur).
requireKey();
test.describe.configure({ timeout: 120_000 });

test("wait, read content, codes, links, search and list", async ({ mail }) => {
  const to = mail.newAddress("live-read");
  const subject = `read ${Date.now()}`;
  await mail.create({ to, send: false, subject, html: sampleHtml("556677"), text: "Hi Ana, your code is 556677." });

  const msg = await mail.waitForEmail(to, { subject });
  expect(mail.subject(msg)).toBe(subject);
  expect(mail.toAddresses(msg)).toContain(to);
  expect(mail.code(msg)).toBe("556677");
  expect(mail.linkParam(msg, "Verify", "token")).toBe("abc");
  expect(mail.utm(mail.link(msg, "Verify"))).toEqual({ utm_source: "email" });
  expect(mail.unsubscribe(msg).bodyLink).toBe("https://example.com/unsubscribe");
  expect(mail.plainText(msg)).toContain("556677");

  // search / list / latest / getById all find it
  expect((await mail.search(to, { subject })).map((s) => s.id)).toContain(msg.id);
  expect((await mail.searchAll(to)).map((s) => s.id)).toContain(msg.id);
  expect((await mail.listAll()).map((s) => s.id)).toContain(msg.id);
  expect((await mail.latest(to))?.id).toBe(msg.id);
  expect((await mail.getById(msg.id!)).subject).toBe(subject);

  // match: ANY finds it by body alone even with a wrong subject
  const any = await mail.waitForEmail(to, { subject: "nope", body: "556677", match: "ANY", timeoutMs: 10_000 });
  expect(any.id).toBe(msg.id);
});

test("subject-only and sender search", async ({ mail }) => {
  const to = mail.newAddress("live-from");
  const subject = `from ${Date.now()}`;
  await mail.create({ to, send: false, subject, text: "body" });
  const byFrom = await mail.waitForEmail(to, { subject });
  const sender = mail.fromAddress(byFrom);
  expect(sender).toBeTruthy();
  expect((await mail.waitForFrom(sender, { subject })).id).toBe(byFrom.id);
});

test("attachments: upload, list, download, base64, save", async ({ mail }, testInfo) => {
  const to = mail.newAddress("live-att");
  const subject = `att ${Date.now()}`;
  const csv = "sku,qty\nA1,2\n";
  await mail.create({ to, send: false, subject, text: "see attached", attachments: [mail.bufferAttachment("order.csv", csv, "text/csv")] });

  const msg = await mail.waitForEmail(to, { subject });
  expect(mail.attachmentNames(msg)).toEqual(["order.csv"]);
  expect(mail.realAttachments(msg)[0]).toMatchObject({ fileName: "order.csv", contentType: "text/csv", inline: false });
  expect((await mail.attachment(msg, "order.csv")).toString()).toBe(csv);
  expect(await mail.attachmentBase64(msg, /\.csv$/)).toBe(Buffer.from(csv).toString("base64"));
  const file = await mail.saveAttachment(msg, "order.csv", testInfo.outputPath("att"));
  expect(file).toMatch(/order\.csv$/);
});

test("raw .eml download", async ({ mail }) => {
  const to = mail.newAddress("live-eml");
  const subject = `eml ${Date.now()}`;
  await mail.create({ to, send: false, subject, text: "raw" });
  const msg = await mail.waitForEmail(to, { subject });
  const eml = (await mail.eml(msg)).toString();
  expect(eml).toContain(`Subject: ${subject}`);
});

test("count, exactly-once, and none", async ({ mail }) => {
  const to = mail.newAddress("live-count");
  const subject = `count ${Date.now()}`;
  await mail.create({ to, send: false, subject, text: "1" });
  await mail.create({ to, send: false, subject, text: "2" });
  expect(await mail.waitForCount(to, 2, { subject })).toHaveLength(2);

  // exactly once: a duplicate must fail
  await expect(mail.waitForExactlyOne(to, { subject }, 1_000)).rejects.toThrow(/Expected exactly 1 message/);

  const single = mail.newAddress("live-once");
  await mail.create({ to: single, send: false, subject, text: "only" });
  await expect(mail.waitForExactlyOne(single, { subject }, 2_000)).resolves.toBeTruthy();

  expect(await mail.expectNoEmail(mail.newAddress("live-none"), { timeoutMs: 3_000 })).toBe(true);
});

test("capture measures delivery time and multiple recipients", async ({ mail }) => {
  const [a, b] = mail.newAddresses(2, "live-multi");
  const subject = `multi ${Date.now()}`;
  const { message, latencyMs } = await mail.capture(a, { subject }, () => mail.create({ to: a, send: false, subject, text: "x" }));
  expect(message.subject).toBe(subject);
  expect(latencyMs).toBeLessThan(60_000);

  await mail.create({ to: b, send: false, subject, text: "y" });
  expect(await mail.waitForEach([a, b], { subject })).toHaveLength(2);
});

test("timeout error lists what did arrive", async ({ mail }) => {
  const to = mail.newAddress("live-miss");
  await mail.create({ to, send: false, subject: "the real subject", text: "x" });
  await mail.waitForEmail(to, { subject: "the real subject" });
  await expect(mail.waitForEmail(to, { subject: "wrong subject", timeoutMs: 3_000 })).rejects.toThrow(/"the real subject"/);
});

test("cleanup deletes only what the test read", async ({ mail }) => {
  const to = mail.newAddress("live-del");
  const subject = `del ${Date.now()}`;
  await mail.create({ to, send: false, subject, text: "x" });
  const msg = await mail.waitForEmail(to, { subject });
  await mail.cleanup();
  await expect(mail.client.messages.getById(msg.id!)).rejects.toThrow();
});

test("template and link checks on a real message", async ({ mail }) => {
  const to = mail.newAddress("live-tpl");
  const subject = `tpl ${Date.now()}`;
  await mail.create({ to, send: false, subject, html: `<p>Hi {{first_name}}</p><a href="http://localhost:3000/x">x</a>`, text: "Hi {{first_name}}" });
  const issues = mail.templateIssues(await mail.waitForEmail(to, { subject })).join("\n");
  expect(issues).toContain("{{first_name}}");
  expect(issues).toContain("not https");
  expect(issues).toContain("internal host");
});
