# Mailosaur email & SMS testing

`src/support/mailosaur.ts` + the `mail` fixture in `src/fixtures/test.ts`. Specs keep importing `{ test, expect }` from `src/fixtures/test`; ask for `mail` when a test needs email or SMS.

```ts
import { test, expect } from "../src/fixtures/test";

test("password reset", async ({ page, mail }) => {
  const email = mail.newAddress("reset");
  // ...request the reset as `email`...
  const msg = await mail.waitForEmail(email, { subject: "Reset your password" });
  await page.goto(mail.link(msg, /reset/i));
});
```

| Env var | What |
|---|---|
| `MAILOSAUR_API_KEY` | API key. A server key covers messages; servers, devices and usage need an account key. |
| `MAILOSAUR_SERVER_ID` | Inbox (server) id. |
| `MAILOSAUR_DOMAIN` | Optional custom domain. Default `<serverId>.mailosaur.net`. |
| `MAILOSAUR_TIMEOUT_MS` | Optional default wait. Default `30000`. |
| `MAILOSAUR_KEEP=1` | Keep messages the test read (default: delete them). |
| `MAIL_EVIDENCE=1` | Attach emails to the report on passing tests too (always on failure). |
| `MAILOSAUR_ALLOW_PURGE=1` | Allow `purgeInbox()`. |

Tests: `tests/mailosaur/*.spec.ts` (no key needed) and `tests/mailosaur/live/` (your inbox; skipped without the env vars, features your plan lacks are skipped with the reason). In CI, add `MAILOSAUR_API_KEY` and `MAILOSAUR_SERVER_ID` as repo secrets.

```bash
npx playwright test tests/mailosaur            # helpers + live (live skips without a key)
MAILOSAUR_API_KEY=... MAILOSAUR_SERVER_ID=... npx playwright test tests/mailosaur/live
```

App-flow examples to copy (reset link, OTP, magic link, order email with BCC/Reply-To/snapshot, one-click unsubscribe, authenticator 2FA, bulk, SMS): [examples/mailosaur-email-flows.example.ts](examples/mailosaur-email-flows.example.ts).

## What's in it

Full list with tests per scenario: **[mailosaur-scenarios.md](mailosaur-scenarios.md)**. Every operation in the Mailosaur Node client is wrapped.

| Area | Methods |
|---|---|
| Addresses | `newAddress`, `newAddresses`, `addressFor`, `generatedAddress`, `isInboxAddress` |
| Wait / find | `waitForEmail`, `waitForSms`, `waitForSmsCode`, `waitForFrom`, `waitForEach`, `waitForCount`, `waitForExactlyOne`, `capture` (with `latencyMs`), `expectNoEmail`, `search`, `searchAll`, `list`, `listAll`, `latest`, `getById` |
| Read | `subject`, `fromAddress`, `fromName`, `toAddresses`, `ccAddresses`, `bccAddresses`, `replyTo`, `envelopeFrom`, `envelopeRecipients`, `wasBcc`, `header`, `headers`, `isSms`, `receivedAt`, `htmlBody`, `textBody`, `plainText` |
| Links & codes | `links`, `link`, `linkParam`, `linksByHost`, `utm`, `unsafeLinks`, `unsubscribe`, `codes`, `code`, `extract` |
| HTML | `render(page, msg)`, `images`, `imagesMissingAlt`, `trackingPixels` |
| Template | `templateIssues(msg, { allowedHosts, requireUnsubscribe })`, `stableText` (for snapshots), `DEFAULT_PLACEHOLDERS` |
| Attachments / raw | `attachmentNames`, `attachmentInfo`, `realAttachments`, `attachment`, `attachmentBase64`, `saveAttachment`, `eml`, `fileAttachment`, `bufferAttachment` |
| Quality | `checkLinks`, `checkImages`, `spamScore`, `spamReport`, `deliverability`, `authResults`, `blockListHits`, `deliverabilityIssues` |
| Previews | `emailClients`, `generatePreviews`, `savePreviews` |
| Send / reply / forward | `create`, `send`, `reply`, `forward` |
| Authenticator OTP | `createDevice`, `devices`, `deviceByName`, `otp`, `deleteDevice` |
| Admin | `server`, `servers`, `messageCount`, `createServer`, `renameServer`, `deleteServer`, `smtpPassword`, `usage`, `remaining`, `usageTransactions` |
| Report / cleanup | `attachToReport`, `deleteMessage`, `cleanup`, `purgeInbox`, `describeMailosaurError` |

`q` is `{ subject?, body?, from?, match?: "ALL" | "ANY", timeoutMs?, receivedAfter? }`. The raw client is `mail.client`.

## Testing with your account

```bash
export MAILOSAUR_API_KEY=...  MAILOSAUR_SERVER_ID=...
npm run test:live
```

Live tests create messages inside your inbox (`send: false`), so nothing leaves Mailosaur. Features your key or plan can't use are **skipped with the reason**, not failed, so one run shows what your account supports. Opt-in extras:

| Env var | Turns on |
|---|---|
| `MAILOSAUR_VERIFIED_EMAIL` | send / reply / forward to that verified external address |
| `MAILOSAUR_PREVIEWS=1` | email-client screenshots |
| `MAILOSAUR_PHONE` + `MAILOSAUR_SMS_EXPECT` | wait for an SMS your app sends |
| `MAILOSAUR_ALLOW_SERVER_ADMIN=1` | create, rename and delete a throwaway inbox |

## Rules it follows

- **No false matches.** Every wait only sees mail received after the test started, and each test makes its own address. Parallel workers never pick up each other's mail.
- **Waits, not sleeps.** `waitForEmail` uses Mailosaur's own wait. When it times out, the error lists the subjects that *did* arrive for that address.
- **Only its own mess.** `cleanup()` deletes the messages the test read, never the whole inbox.
- **Evidence.** On failure, each email the test read is attached to the HTML report as text and HTML.

