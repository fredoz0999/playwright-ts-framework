import { test } from "../../../src/fixtures/test";
import { describeMailosaurError } from "../../../src/support/mailosaur";

export const hasKey = !!process.env.MAILOSAUR_API_KEY && !!process.env.MAILOSAUR_SERVER_ID;

/** Skips the whole file when MAILOSAUR_* is not set. */
export function requireKey() {
  test.skip(!hasKey, "MAILOSAUR_API_KEY / MAILOSAUR_SERVER_ID not set");
}

/**
 * Runs a call that needs an account key or a plan feature. On 401/403 the test is skipped with
 * the reason (not failed), so one run tells you what your key and plan can do.
 */
export async function orSkip<T>(what: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const code = (e as { httpStatusCode?: number }).httpStatusCode;
    if (code === 401 || code === 403) test.skip(true, `${what}: ${describeMailosaurError(e)}`);
    throw new Error(`${what}: ${describeMailosaurError(e)}`);
  }
}

/** Small HTML email with a code, links, an image, a tracking pixel and an unsubscribe link. */
export const sampleHtml = (code: string) =>
  `<p>Hi Ana, your code is <b>${code}</b>.</p>` +
  `<a href="https://example.com/verify?token=abc&utm_source=email">Verify</a> ` +
  `<a href="https://example.com/unsubscribe">Unsubscribe</a>` +
  `<img src="https://example.com/logo.png" alt="Logo">`;
