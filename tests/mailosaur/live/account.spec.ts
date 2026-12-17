import { test, expect } from "../../../src/fixtures/test";
import { requireKey, orSkip } from "./_live";

// Servers (inboxes), usage and virtual authenticator devices. These need an account-level key;
// with a server key they are skipped and the skip reason says so.
requireKey();

test("inbox details and message count", async ({ mail }) => {
  const server = await orSkip("servers.get", () => mail.server());
  expect(server.id).toBe(mail.serverId);
  expect(typeof (await mail.messageCount())).toBe("number");
  expect((await mail.servers()).map((s) => s.id)).toContain(mail.serverId);
});

test("SMTP/POP3 password", async ({ mail }) => {
  const pw = await orSkip("servers.getPassword", () => mail.smtpPassword());
  expect(pw.length).toBeGreaterThan(0);
});

test("usage limits and transactions", async ({ mail }) => {
  const limits = await orSkip("usage.limits", () => mail.usage());
  expect(limits).toBeTruthy();
  const left = await mail.remaining();
  if (left.email !== undefined) expect(left.email).toBeGreaterThanOrEqual(0);
  expect(Array.isArray(await orSkip("usage.transactions", () => mail.usageTransactions()))).toBe(true);
});

test("virtual authenticator device: create, list, OTP, delete", async ({ mail }) => {
  // Test-only secret (RFC 6238 sample in base32). Never put a real user's secret here.
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const name = `qa-device-${Date.now()}`;
  const device = await orSkip("devices.create", () => mail.createDevice(name, secret));
  try {
    expect((await mail.deviceByName(name))?.id).toBe(device.id);
    const fromDevice = await mail.otp(device.id!);
    const fromSecret = await mail.otp(secret);
    expect(fromDevice).toMatch(/^\d{6}$/);
    // Both read the same 30 s window unless the clock ticked between calls.
    expect([fromSecret, await mail.otp(secret)]).toContain(fromDevice);
  } finally {
    await mail.deleteDevice(device.id!);
  }
  expect(await mail.deviceByName(name)).toBeUndefined();
});

test("create, rename and delete a throwaway inbox", async ({ mail }) => {
  test.skip(process.env.MAILOSAUR_ALLOW_SERVER_ADMIN !== "1", "set MAILOSAUR_ALLOW_SERVER_ADMIN=1 to create/delete inboxes");
  const s = await orSkip("servers.create", () => mail.createServer(`qa-temp-${Date.now()}`));
  try {
    const renamed = await mail.renameServer("qa-temp-renamed", s.id!);
    expect(renamed.name).toBe("qa-temp-renamed");
  } finally {
    await mail.deleteServer(s.id!);
  }
});
