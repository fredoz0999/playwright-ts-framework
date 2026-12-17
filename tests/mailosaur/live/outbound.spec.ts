import { test, expect } from "../../../src/fixtures/test";
import { requireKey, orSkip } from "./_live";

// Send, reply, forward, previews and SMS. These leave Mailosaur or use paid features, so each
// is opt-in with its own env var:
//   MAILOSAUR_VERIFIED_EMAIL  an external address verified in your Mailosaur account
//   MAILOSAUR_PREVIEWS=1      your plan includes email previews
//   MAILOSAUR_PHONE + MAILOSAUR_SMS_EXPECT  a Mailosaur number and text of an SMS your app sends
requireKey();
const verified = process.env.MAILOSAUR_VERIFIED_EMAIL;

test("send, reply and forward to a verified address", async ({ mail }) => {
  test.skip(!verified, "set MAILOSAUR_VERIFIED_EMAIL");
  const sent = await orSkip("messages.create send", () =>
    mail.send(verified!, `send ${Date.now()}`, { text: "sent by test", attachments: [mail.bufferAttachment("note.txt", "hello")] }),
  );
  expect(sent.id).toBeTruthy();

  // Seed a message "from" the verified address so reply goes back to it.
  const to = mail.newAddress("live-reply");
  const subject = `reply ${Date.now()}`;
  await mail.create({ to, from: verified, send: false, subject, text: "please reply" });
  const msg = await mail.waitForEmail(to, { subject });
  expect((await mail.reply(msg, { text: "replied by test" })).id).toBeTruthy();
  expect((await mail.forward(msg, verified!, { text: "forwarded by test" })).id).toBeTruthy();
});

test("email client previews", async ({ mail }, testInfo) => {
  test.skip(process.env.MAILOSAUR_PREVIEWS !== "1", "set MAILOSAUR_PREVIEWS=1 if your plan has previews");
  test.setTimeout(300_000);
  const clients = await orSkip("previews.listEmailClients", () => mail.emailClients());
  expect(clients.length).toBeGreaterThan(0);
  const to = mail.newAddress("live-preview");
  const subject = `preview ${Date.now()}`;
  await mail.create({ to, send: false, subject, html: "<h1>Preview</h1><p>Hello</p>" });
  const files = await mail.savePreviews(await mail.waitForEmail(to, { subject }), clients.slice(0, 1), testInfo.outputPath("previews"));
  expect(files).toHaveLength(1);
  await testInfo.attach("preview", { path: files[0], contentType: "image/png" });
});

test("SMS arrives and has a code", async ({ mail }) => {
  const phone = process.env.MAILOSAUR_PHONE;
  test.skip(!phone || !process.env.MAILOSAUR_SMS_EXPECT, "set MAILOSAUR_PHONE and MAILOSAUR_SMS_EXPECT, then trigger the SMS from your app");
  const sms = await mail.waitForSms(phone!, { body: process.env.MAILOSAUR_SMS_EXPECT, timeoutMs: 120_000 });
  expect(mail.isSms(sms)).toBe(true);
  expect(mail.code(sms)).toMatch(/^\d{4,8}$/);
});
