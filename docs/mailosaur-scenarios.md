# Scenario coverage

What this library covers, the method for each, and where it is tested.
**U** = unit test (no key) · **L** = live test against your inbox · **E** = example flow for your app.

## 1. Every Mailosaur API operation (client v11.2)

| API operation | Util method | Test |
|---|---|---|
| `messages.get` (wait + full message) | `waitForEmail`, `waitForSms`, `waitForFrom`, `waitForEach`, `capture`, `waitForExactlyOne` | L |
| `messages.search` | `search`, `searchAll`, `waitForCount`, `expectNoEmail` | L |
| `messages.list` | `list`, `listAll`, `latest` | L |
| `messages.getById` | `getById` | L |
| `messages.create` | `create`, `send` | L |
| `messages.reply` | `reply` | L (opt-in) |
| `messages.forward` | `forward` | L (opt-in) |
| `messages.del` | `deleteMessage`, `cleanup` | L |
| `messages.deleteAll` | `purgeInbox` (guarded) | U |
| `messages.generatePreviews` | `generatePreviews`, `savePreviews` | L (opt-in) |
| `files.getAttachment` | `attachment`, `attachmentBase64`, `saveAttachment` | L |
| `files.getEmail` | `eml` | L |
| `files.getPreview` | `savePreviews` | L (opt-in) |
| `analysis.spam` | `spamScore`, `spamReport` | L |
| `analysis.deliverability` | `deliverability`, `authResults`, `blockListHits`, `deliverabilityIssues` | L |
| `previews.listEmailClients` | `emailClients` | L (opt-in) |
| `devices.create / list / otp / del` | `createDevice`, `devices`, `deviceByName`, `otp`, `deleteDevice` | L |
| `servers.list / get / create / update / del` | `servers`, `server`, `messageCount`, `createServer`, `renameServer`, `deleteServer` | L |
| `servers.getPassword` | `smtpPassword` | L |
| `servers.generateEmailAddress` | `generatedAddress` | U |
| `usage.limits / transactions` | `usage`, `remaining`, `usageTransactions` | L |
| Search options: `match`, `receivedAfter`, `page`, `itemsPerPage`, `dir`, `errorOnTimeout`, `timeout` | `MailQuery` + `search(..., dir)` | L |

## 2. Test scenarios

| Scenario | How | Test |
|---|---|---|
| Sign-up / account verification link | `waitForEmail` → `link()` → `page.goto` | E |
| Password reset link, token param | `link`, `linkParam(msg, "Reset", "token")` | U, E |
| Magic link works once, then rejected | `link` + revisit | E |
| Email OTP / verification code | `code()` (Mailosaur extraction, regex fallback) | U, L, E |
| SMS OTP | `waitForSms`, `waitForSmsCode` | L (opt-in), E |
| Authenticator-app (TOTP) 2FA | `otp(secret)` or a virtual device | L, E |
| Order / receipt content | `extract(msg, /Order #(\d+)/)`, `plainText`, `render(page, msg)` + locators | U, E |
| Attachment present, type, content | `attachmentNames`, `realAttachments`, `attachment` | U, L, E |
| Inline (cid:) images vs real attachments | `attachmentInfo().inline` | U |
| From, To, Cc, Bcc | `fromAddress`, `toAddresses`, `ccAddresses`, `bccAddresses` | U, L |
| BCC copy (envelope only) | `envelopeRecipients`, `wasBcc` | U, E |
| Reply-To and bounce (envelope) sender | `replyTo`, `envelopeFrom` | U, E |
| Custom headers | `header`, `headers` | U |
| Multiple recipients each get one | `waitForEach` | L, E |
| Recipients don't see each other | `ccAddresses` / `toAddresses` on each copy | E |
| Sent exactly once (no duplicates) | `waitForExactlyOne` | L, E |
| Not sent (opt-out, disabled user, wrong role) | `expectNoEmail` | L, E |
| N emails in a sequence (drip, reminders) | `waitForCount` | L |
| Delivery time / SLA | `capture` → `latencyMs` | L, E |
| Broken links | `checkLinks(request, msg)` | L, E |
| Broken images | `checkImages(request, msg)` | E |
| Unsafe links: http, localhost, IPs, staging hosts, `#` | `unsafeLinks(msg, allowedHosts)` | U, L |
| UTM / tracking params | `utm(href)`, `linksByHost` | U, L |
| Tracking pixels | `trackingPixels` | U |
| Unsubscribe: header, mailto, one-click, body link | `unsubscribe` | U, L, E |
| Unreplaced placeholders (`{{name}}`, `%NAME%`, `*\|FNAME\|*`, `undefined`, `NaN`, `[object Object]`) | `templateIssues` | U, L |
| Missing text part, empty subject, Gmail clipping (>102 KB), images without alt | `templateIssues` | U |
| Template regression (snapshot) | `expect(mail.stableText(msg)).toMatchSnapshot()` | U, E |
| HTML assertions like a page | `render(page, msg)` | U, E |
| Spam score and fired rules | `spamReport` | L |
| SPF / DKIM / DMARC | `authResults`, `deliverabilityIssues` | L |
| Block lists, scripts/iframes, short URLs | `blockListHits`, `deliverabilityIssues` | L |
| Looks right in Outlook / Gmail / iPhone | `savePreviews` | L (opt-in) |
| Inbound email (support inbox, reply-to-ticket) | `create`, `reply`, `forward` | L (opt-in) |
| Raw MIME checks | `eml` | L |
| Plan running out | `remaining()` | L |
| Bad key / wrong server / no permission | `describeMailosaurError` | U |
| Parallel runs don't collide | per-test `newAddress` + `since` filter | built into the fixture |
| Evidence on failure | emails attached to the report | built into the fixture |

## 3. Outside the client library

Only operations in the official Node client (v11.2) are wrapped. For anything else, use `mail.client` directly or the REST API with the same key.
