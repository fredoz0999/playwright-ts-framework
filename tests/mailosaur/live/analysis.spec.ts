import { test, expect } from "../../../src/fixtures/test";
import { requireKey, orSkip, sampleHtml } from "./_live";

// Spam and deliverability analysis. Messages created by the API have no real SMTP path, so
// SPF/DKIM/DMARC results are only checked for shape here; run these on your app's real emails.
requireKey();

test("spam report and deliverability shape", async ({ mail }) => {
  const to = mail.newAddress("live-spam");
  const subject = `spam ${Date.now()}`;
  await mail.create({ to, send: false, subject, html: sampleHtml("1234"), text: "code 1234" });
  const msg = await mail.waitForEmail(to, { subject });

  const spam = await orSkip("spam analysis", () => mail.spamReport(msg));
  expect(typeof spam.score).toBe("number");
  expect(Array.isArray(spam.rules)).toBe(true);
  expect(await mail.spamScore(msg)).toBe(spam.score);

  const report = await orSkip("deliverability", () => mail.deliverability(msg));
  expect(report).toBeTruthy();
  const auth = await mail.authResults(msg);
  expect(Array.isArray(auth.dkim)).toBe(true);
  expect(Array.isArray(await mail.blockListHits(msg))).toBe(true);
  expect(Array.isArray(await mail.deliverabilityIssues(msg))).toBe(true);
});

test("link and image checks reach the network", async ({ mail, request }) => {
  const to = mail.newAddress("live-links");
  const subject = `links ${Date.now()}`;
  await mail.create({ to, send: false, subject, html: `<a href="https://mailosaur.com/">ok</a><a href="https://mailosaur.com/this-page-does-not-exist-404">bad</a>` });
  const checks = await mail.checkLinks(request, await mail.waitForEmail(to, { subject }));
  expect(checks.find((c) => c.text === "ok")?.ok).toBe(true);
  expect(checks.find((c) => c.text === "bad")?.ok).toBe(false);
});
