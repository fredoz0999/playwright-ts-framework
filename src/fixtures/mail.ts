import type { TestInfo } from "@playwright/test";
import { MailosaurUtil } from "../support/mailosaur";

/**
 * `mail` fixture (Mailosaur). Only tests that ask for `mail` need MAILOSAUR_API_KEY and
 * MAILOSAUR_SERVER_ID, so the rest of the suite runs without them.
 * - Searches only see mail received after the test started (5 s clock-skew margin).
 * - Emails the test read are attached to the report on failure (always with MAIL_EVIDENCE=1).
 * - Read messages are deleted afterwards unless MAILOSAUR_KEEP=1.
 */
export const mailFixture = async ({}, use: (m: MailosaurUtil) => Promise<void>, testInfo: TestInfo) => {
  const mail = new MailosaurUtil({ since: new Date(Date.now() - 5_000) });
  await use(mail);
  const failed = testInfo.status !== testInfo.expectedStatus;
  if (failed || process.env.MAIL_EVIDENCE === "1") await mail.attachToReport(testInfo);
  if (process.env.MAILOSAUR_KEEP !== "1") await mail.cleanup();
};
