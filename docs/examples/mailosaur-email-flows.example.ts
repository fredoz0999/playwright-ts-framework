// Examples of the Mailosaur utils. Swap URLs and locators for your app's page objects.
import { test, expect } from "../../src/fixtures/test";

test.describe("Email flows", () => {
  test("password reset link opens the new-password page", async ({ page, mail }) => {
    const email = mail.newAddress("reset");

    await test.step("Request a reset", async () => {
      await page.goto("/forgot-password");
      await page.getByLabel("Email").fill(email);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByText("Check your email")).toBeVisible();
    });

    await test.step("Check the email and follow its link", async () => {
      const msg = await mail.waitForEmail(email, { subject: "Reset your password" });
      expect(mail.fromAddress(msg)).toBe("no-reply@example.com");
      expect(mail.toAddresses(msg)).toEqual([email]);
      await page.goto(mail.link(msg, /reset/i));
      await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
    });
  });

  test("sign-in code from email is accepted", async ({ page, mail }) => {
    const email = mail.newAddress("otp");
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Email me a code" }).click();

    const code = mail.code(await mail.waitForEmail(email, { subject: "Your code" }));
    await page.getByLabel("Code").fill(code);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/account/);
  });

  test("order confirmation content, links and attachment", async ({ page, request, mail }) => {
    const email = mail.newAddress("order");
    // ...place an order as `email`...
    const msg = await mail.waitForEmail(email, { subject: "Order confirmation" });

    expect(mail.extract(msg, /Order #(\d+)/)).toMatch(/^\d+$/);
    expect(mail.header(msg, "List-Unsubscribe")).toBeTruthy();
    expect(mail.attachmentNames(msg)).toContain("invoice.pdf");
    expect((await mail.attachment(msg, "invoice.pdf")).subarray(0, 4).toString()).toBe("%PDF");

    const broken = (await mail.checkLinks(request, msg)).filter((l) => !l.ok);
    expect(broken, JSON.stringify(broken, null, 2)).toEqual([]);
    expect(mail.imagesMissingAlt(msg)).toEqual([]);

    // Assert the HTML like a page
    await mail.render(page, msg);
    await expect(page.getByRole("link", { name: "Track your order" })).toBeVisible();
  });

  test("unsubscribed user gets no newsletter", async ({ mail }) => {
    const email = mail.newAddress("unsub");
    // ...trigger the send for this user...
    expect(await mail.expectNoEmail(email, { subject: "Newsletter", timeoutMs: 10_000 })).toBe(true);
  });

  test("welcome email passes spam and auth checks", async ({ mail }) => {
    const email = mail.newAddress("welcome");
    // ...sign up as `email`...
    const msg = await mail.waitForEmail(email, { subject: "Welcome" });
    expect(await mail.spamScore(msg)).toBeLessThan(5);
    expect(await mail.authResults(msg)).toMatchObject({ spf: "Pass", dmarc: "Pass" });
  });

  test("SMS code", async ({ page, mail }) => {
    const phone = process.env.MAILOSAUR_PHONE!; // a number on your Mailosaur account
    // ...trigger the SMS...
    const sms = await mail.waitForSms(phone, { body: "verification code" });
    await page.getByLabel("Code").fill(mail.code(sms));
  });

  test("order email: exactly once, BCC copy, Reply-To, template clean, snapshot", async ({ page, mail }) => {
    const buyer = mail.newAddress("buyer");
    const auditBcc = process.env.AUDIT_BCC_ADDRESS; // if your app BCCs an inbox address
    // Capture times the email from the click that sends it.
    const { message: msg, latencyMs } = await mail.capture(buyer, { subject: "Order confirmation" }, async () => {
      await page.goto("/checkout");
      await page.getByLabel("Email").fill(buyer);
      await page.getByRole("button", { name: "Place order" }).click();
    });
    expect(latencyMs, "order email should arrive within 60 s").toBeLessThan(60_000);

    await mail.waitForExactlyOne(buyer, { subject: "Order confirmation" }); // no double send
    expect(mail.replyTo(msg)).toBe("support@example.com");
    expect(mail.templateIssues(msg, { allowedHosts: ["example.com"] })).toEqual([]);
    expect(mail.stableText(msg)).toMatchSnapshot("order-confirmation.txt");

    if (auditBcc) {
      const copy = await mail.waitForEmail(auditBcc, { subject: "Order confirmation" });
      expect(mail.wasBcc(copy, auditBcc)).toBe(true);
    }
  });

  test("marketing email: one-click unsubscribe works", async ({ request, mail }) => {
    const email = mail.newAddress("promo");
    // ...opt this user in and trigger the campaign...
    const msg = await mail.waitForEmail(email, { subject: "Weekly deals" });
    const unsub = mail.unsubscribe(msg);
    expect(unsub.oneClick).toBe(true);
    const res = await request.post(unsub.urls[0], { form: { "List-Unsubscribe": "One-Click" } });
    expect(res.ok()).toBe(true);
    expect(await mail.expectNoEmail(email, { subject: "Weekly deals", timeoutMs: 15_000 })).toBe(true);
  });

  test("magic link works once, then is rejected", async ({ page, mail }) => {
    const email = mail.newAddress("magic");
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    const link = mail.link(await mail.waitForEmail(email, { subject: "Sign in" }), /sign.?in/i);

    await page.goto(link);
    await expect(page).toHaveURL(/\/account/);
    await page.context().clearCookies();
    await page.goto(link);
    await expect(page.getByText(/expired|already used|invalid/i)).toBeVisible();
  });

  test("authenticator-app 2FA with a Mailosaur virtual device", async ({ page, mail }) => {
    await page.goto("/settings/security");
    await page.getByRole("button", { name: "Set up authenticator app" }).click();
    const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
    await page.getByLabel("Code").fill(await mail.otp(secret));
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText("Two-factor authentication is on")).toBeVisible();
  });

  test("bulk notification reaches every recipient", async ({ mail }) => {
    const team = mail.newAddresses(3, "team");
    // ...add `team` as watchers and trigger the notification...
    const msgs = await mail.waitForEach(team, { subject: "Ticket updated" });
    for (const m of msgs) expect(mail.ccAddresses(m)).toEqual([]); // nobody sees the others' addresses
  });
});

