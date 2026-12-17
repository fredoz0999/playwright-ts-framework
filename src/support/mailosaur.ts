import MailosaurClient from "mailosaur";
import type {
  DeliverabilityReport,
  Device,
  Link,
  Message,
  MessageCreateOptions,
  MessageForwardOptions,
  MessageReplyOptions,
  MessageSummary,
  PreviewListResult,
  Server,
  UsageAccountLimits,
  UsageTransaction,
} from "mailosaur/models";
import type { APIRequestContext, Page, TestInfo } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/**
 * Mailosaur utilities for Playwright + TypeScript.
 *
 * Env:
 *   MAILOSAUR_API_KEY       API key (server key is enough; account key for servers/usage/devices)
 *   MAILOSAUR_SERVER_ID     inbox (server) id
 *   MAILOSAUR_DOMAIN        optional, default "<serverId>.mailosaur.net"
 *   MAILOSAUR_TIMEOUT_MS    optional default wait, default 30000
 *   MAILOSAUR_ALLOW_PURGE   set to "1" to allow purgeInbox()
 *
 * Isolation rules built in:
 *   - every wait/search only sees mail received after `since` (the test start, via the fixture)
 *   - each test makes its own address with newAddress(), so parallel workers never share mail
 *   - cleanup() deletes only the messages this instance read, never the whole inbox
 */

export type MailQuery = {
  subject?: string;
  body?: string;
  from?: string;
  /** ALL (default): every field must match. ANY: one is enough. */
  match?: "ALL" | "ANY";
  timeoutMs?: number;
  /** Override the instance's `since`. */
  receivedAfter?: Date;
};

export type LinkCheck = { href: string; text?: string; status: number; ok: boolean };

/** Base64 attachment for create/reply/send. Build one with MailosaurUtil.fileAttachment(). */
export type OutgoingAttachment = { fileName: string; contentType: string; content: string; contentId?: string };

export type AttachmentInfo = { id: string; fileName: string; contentType: string; length: number; inline: boolean; contentId?: string };

export type UnsubscribeInfo = {
  /** Raw List-Unsubscribe header, if any. */
  header?: string;
  urls: string[];
  mailtos: string[];
  /** RFC 8058 one-click: List-Unsubscribe-Post: List-Unsubscribe=One-Click */
  oneClick: boolean;
  /** Unsubscribe link in the body, if any. */
  bodyLink?: string;
};

export type TemplateCheckOptions = {
  /** Hosts links may point to, e.g. ["www.wesco.com", "click.mail.wesco.com"]. Others are reported. */
  allowedHosts?: string[];
  /** Report a missing List-Unsubscribe header (marketing mail). Default false. */
  requireUnsubscribe?: boolean;
  /** Report a missing text/plain part. Default true. */
  requireTextPart?: boolean;
  /** Gmail clips HTML over ~102 KB. Default 102_000 bytes. */
  maxHtmlBytes?: number;
  /** Extra placeholder patterns to flag. */
  placeholders?: RegExp[];
};

/** Placeholder and broken-merge patterns that should never reach a customer. */
export const DEFAULT_PLACEHOLDERS: RegExp[] = [
  /\{\{[^}]*\}\}/, // {{name}}
  /\{%[^%]*%\}/, // {% if %}
  /\$\{[^}]*\}/, // ${name}
  /%%?[A-Z][A-Z0-9_]+%%?/, // %FIRST_NAME% / %%NAME%%
  /\[\[[^\]]*\]\]/, // [[name]]
  /\*\|[A-Z_]+\|\*/, // *|FNAME|* (Mailchimp)
  /\b(?:undefined|NaN)\b/,
  /\[object Object\]/,
  /\bnull\b(?=[\s,.!])/,
];

export class MailosaurUtil {
  readonly client: MailosaurClient;
  readonly serverId: string;
  readonly domain: string;
  readonly since: Date;
  readonly defaultTimeout: number;
  /** Messages read by this instance, in order. */
  readonly read: Message[] = [];

  constructor(opts: { apiKey?: string; serverId?: string; domain?: string; since?: Date; timeoutMs?: number } = {}) {
    const apiKey = opts.apiKey ?? process.env.MAILOSAUR_API_KEY;
    const serverId = opts.serverId ?? process.env.MAILOSAUR_SERVER_ID;
    if (!apiKey) throw new Error("MAILOSAUR_API_KEY is not set.");
    if (!serverId) throw new Error("MAILOSAUR_SERVER_ID is not set.");
    this.client = new MailosaurClient(apiKey);
    this.serverId = serverId;
    this.domain = opts.domain ?? process.env.MAILOSAUR_DOMAIN ?? `${serverId}.mailosaur.net`;
    this.since = opts.since ?? new Date();
    this.defaultTimeout = opts.timeoutMs ?? Number(process.env.MAILOSAUR_TIMEOUT_MS ?? 30_000);
  }

  // ───────────────────────────── addresses

  /** Unique address on the inbox, e.g. "signup-lx2k9a8f3q@abc123.mailosaur.net". */
  newAddress(tag = "qa"): string {
    const safe = tag.toLowerCase().replace(/[^a-z0-9.-]/g, "-").slice(0, 30);
    return `${safe}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}@${this.domain}`;
  }

  newAddresses(count: number, tag = "qa"): string[] {
    return Array.from({ length: count }, () => this.newAddress(tag));
  }

  /** Any address works: this just checks one belongs to the inbox. */
  isInboxAddress(address: string): boolean {
    return address.toLowerCase().endsWith(`@${this.domain.toLowerCase()}`);
  }

  /** Fixed, readable address, e.g. addressFor("order-123") → order-123@abc123.mailosaur.net. */
  addressFor(localPart: string): string {
    return `${localPart}@${this.domain}`;
  }

  /** Random address from the official client helper (always on <serverId>.mailosaur.net). */
  generatedAddress(): string {
    return this.client.servers.generateEmailAddress(this.serverId);
  }

  // ───────────────────────────── waiting and finding

  /** Waits for the first email to `to` that matches. Returns the full message. */
  async waitForEmail(to: string, q: MailQuery = {}): Promise<Message> {
    return this.waitFor(to, q);
  }

  /** Waits for an SMS to a Mailosaur phone number (e.g. "4471235554444"). */
  async waitForSms(phone: string, q: Omit<MailQuery, "subject" | "from"> = {}): Promise<Message> {
    return this.waitFor(phone, q);
  }

  /** Waits for a message from a sender, to any address on the inbox. */
  async waitForFrom(from: string, q: Omit<MailQuery, "from"> = {}): Promise<Message> {
    return this.track(
      await this.client.messages.get(this.serverId, this.criteria(undefined, { ...q, from }), this.options(q)),
    );
  }

  /** Waits until at least `count` matching messages arrived; returns them newest first, full. */
  async waitForCount(to: string, count: number, q: MailQuery = {}): Promise<Message[]> {
    const deadline = Date.now() + (q.timeoutMs ?? this.defaultTimeout);
    let items: MessageSummary[] = [];
    while (Date.now() < deadline) {
      const res = await this.client.messages.search(this.serverId, this.criteria(to, q), {
        ...this.options(q),
        timeout: 0,
        errorOnTimeout: false,
      });
      items = res.items ?? [];
      if (items.length >= count) return Promise.all(items.slice(0, count).map((s) => this.getById(s.id)));
      await new Promise((r) => setTimeout(r, 1_000));
    }
    throw new Error(`Expected ${count} message(s) to ${to}, got ${items.length}: ${items.map((i) => i.subject).join(" | ")}`);
  }

  /**
   * Waits for the email, then waits `settleMs` more and fails if a duplicate arrived.
   * For "send exactly once" checks (double-click submit, retried jobs).
   */
  async waitForExactlyOne(to: string, q: MailQuery = {}, settleMs = 5_000): Promise<Message> {
    const msg = await this.waitFor(to, q);
    await new Promise((r) => setTimeout(r, settleMs));
    const all = await this.search(to, { ...q, timeoutMs: 0 });
    if (all.length !== 1) {
      throw new Error(`Expected exactly 1 message to ${to}, got ${all.length}: ${all.map((m) => `"${m.subject}" @ ${m.received}`).join(", ")}`);
    }
    return msg;
  }

  /** Waits for one email to each address (bulk notifications, multiple recipients). */
  async waitForEach(addresses: string[], q: MailQuery = {}): Promise<Message[]> {
    return Promise.all(addresses.map((a) => this.waitFor(a, q)));
  }

  /**
   * Runs `action`, then waits for the email it triggers. Only mail received after the action
   * started can match, and the result says how long delivery took.
   */
  async capture(to: string, q: MailQuery, action: () => Promise<unknown>): Promise<{ message: Message; latencyMs: number }> {
    const started = new Date(Date.now() - 2_000);
    await action();
    const message = await this.waitFor(to, { ...q, receivedAfter: started });
    return { message, latencyMs: this.latencyMs(message, started) };
  }

  /** Waits for an SMS and returns its code. */
  async waitForSmsCode(phone: string, q: Omit<MailQuery, "subject" | "from"> = {}): Promise<string> {
    return this.code(await this.waitForSms(phone, q));
  }

  /** ms between `sentAt` and when Mailosaur received the message. */
  latencyMs(msg: Message, sentAt: Date): number {
    return new Date(msg.received ?? Date.now()).getTime() - sentAt.getTime();
  }

  /** True when nothing matching arrives in the wait. For "must not send" checks. */
  async expectNoEmail(to: string, q: MailQuery = {}): Promise<boolean> {
    const res = await this.client.messages.search(this.serverId, this.criteria(to, q), {
      ...this.options({ ...q, timeoutMs: q.timeoutMs ?? 10_000 }),
      errorOnTimeout: false,
    });
    return (res.items ?? []).length === 0;
  }

  /** Summaries (no body) matching criteria, newest first. Does not wait. `dir` is a mailbox folder, e.g. "Sent". */
  async search(to: string | undefined, q: MailQuery = {}, page = 0, itemsPerPage = 50, dir?: string): Promise<MessageSummary[]> {
    const res = await this.client.messages.search(this.serverId, this.criteria(to, q), {
      receivedAfter: q.receivedAfter ?? this.since,
      page,
      itemsPerPage,
      timeout: 0,
      errorOnTimeout: false,
      dir,
    });
    return res.items ?? [];
  }

  /** Every matching summary, across all pages. */
  async searchAll(to: string | undefined, q: MailQuery = {}, itemsPerPage = 100): Promise<MessageSummary[]> {
    const out: MessageSummary[] = [];
    for (let page = 0; ; page++) {
      const items = await this.search(to, q, page, itemsPerPage);
      out.push(...items);
      if (items.length < itemsPerPage) return out;
    }
  }

  /** Newest summaries in the inbox since `since`. */
  async list(itemsPerPage = 50, page = 0, dir?: string): Promise<MessageSummary[]> {
    const res = await this.client.messages.list(this.serverId, { receivedAfter: this.since, itemsPerPage, page, dir });
    return res.items ?? [];
  }

  /** Every summary in the inbox since `since`, across all pages. */
  async listAll(itemsPerPage = 100): Promise<MessageSummary[]> {
    const out: MessageSummary[] = [];
    for (let page = 0; ; page++) {
      const items = await this.list(itemsPerPage, page);
      out.push(...items);
      if (items.length < itemsPerPage) return out;
    }
  }

  /** Newest full message to `to` (or in the inbox) since `since`, or undefined. */
  async latest(to?: string): Promise<Message | undefined> {
    const items = to ? await this.search(to, {}, 0, 1) : await this.list(1);
    return items[0] ? this.getById(items[0].id) : undefined;
  }

  async getById(id: string): Promise<Message> {
    return this.track(await this.client.messages.getById(id));
  }

  // ───────────────────────────── reading content

  subject(msg: Message): string {
    return msg.subject ?? "";
  }

  fromAddress(msg: Message): string {
    return msg.from?.[0]?.email ?? msg.from?.[0]?.phone ?? "";
  }

  fromName(msg: Message): string {
    return msg.from?.[0]?.name ?? "";
  }

  toAddresses(msg: Message): string[] {
    return (msg.to ?? []).map((a) => a.email ?? a.phone ?? "");
  }

  ccAddresses(msg: Message): string[] {
    return (msg.cc ?? []).map((a) => a.email ?? "");
  }

  bccAddresses(msg: Message): string[] {
    return (msg.bcc ?? []).map((a) => a.email ?? "");
  }

  htmlBody(msg: Message): string {
    return msg.html?.body ?? "";
  }

  textBody(msg: Message): string {
    return msg.text?.body ?? "";
  }

  /** Text body, or HTML stripped of tags when there is no text part. Whitespace collapsed. */
  plainText(msg: Message): string {
    const raw = msg.text?.body || (msg.html?.body ?? "").replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, " ");
    return raw.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  }

  /** Header value, case-insensitive (e.g. "Reply-To", "List-Unsubscribe"). */
  header(msg: Message, name: string): string | undefined {
    return msg.metadata?.headers?.find((h) => h.field?.toLowerCase() === name.toLowerCase())?.value;
  }

  headers(msg: Message): Record<string, string> {
    return Object.fromEntries((msg.metadata?.headers ?? []).map((h) => [h.field ?? "", h.value ?? ""]));
  }

  isSms(msg: Message): boolean {
    return msg.type === "SMS";
  }

  receivedAt(msg: Message): Date {
    return new Date(msg.received ?? 0);
  }

  /** Address from the Reply-To header, if any. */
  replyTo(msg: Message): string | undefined {
    const v = this.header(msg, "Reply-To");
    return v?.match(/<([^>]+)>/)?.[1] ?? v?.trim();
  }

  /** SMTP envelope sender (MAIL FROM / Return-Path), which can differ from the From header. */
  envelopeFrom(msg: Message): string | undefined {
    return msg.metadata?.mailFrom;
  }

  /** SMTP envelope recipients (RCPT TO). Includes BCC recipients, which never show in To/Cc. */
  envelopeRecipients(msg: Message): string[] {
    return (msg.metadata?.rcptTo ?? []).map((a) => a.email ?? "").filter(Boolean);
  }

  /** True when `address` received this copy as BCC: on the envelope, not in To or Cc. */
  wasBcc(msg: Message, address: string): boolean {
    const a = address.toLowerCase();
    const visible = [...this.toAddresses(msg), ...this.ccAddresses(msg)].map((x) => x.toLowerCase());
    const env = this.envelopeRecipients(msg).map((x) => x.toLowerCase());
    return (env.includes(a) || this.bccAddresses(msg).map((x) => x.toLowerCase()).includes(a)) && !visible.includes(a);
  }

  /** Unsubscribe options: header URLs, mailto, RFC 8058 one-click, and a body link. */
  unsubscribe(msg: Message): UnsubscribeInfo {
    const header = this.header(msg, "List-Unsubscribe");
    const parts = [...(header ?? "").matchAll(/<([^>]+)>/g)].map((m) => m[1]);
    const post = this.header(msg, "List-Unsubscribe-Post") ?? "";
    const bodyLink = this.links(msg).find((l) => /unsubscribe|opt.?out|preferences/i.test(`${l.text} ${l.href}`))?.href;
    return {
      header,
      urls: parts.filter((p) => /^https?:/i.test(p)),
      mailtos: parts.filter((p) => /^mailto:/i.test(p)),
      oneClick: /List-Unsubscribe=One-Click/i.test(post),
      bodyLink,
    };
  }

  /** All links (HTML part first, then text), de-duplicated by href. */
  links(msg: Message): Link[] {
    const seen = new Set<string>();
    return [...(msg.html?.links ?? []), ...(msg.text?.links ?? [])].filter((l) => {
      if (!l.href || seen.has(l.href)) return false;
      seen.add(l.href);
      return true;
    });
  }

  /** href of the first link whose text or href matches. Throws listing the links it saw. */
  link(msg: Message, match: string | RegExp): string {
    const all = this.links(msg);
    const hit = all.find((l) => {
      const hay = `${l.text ?? ""} ${l.href ?? ""}`;
      return typeof match === "string" ? hay.toLowerCase().includes(match.toLowerCase()) : match.test(hay);
    });
    if (!hit?.href) throw new Error(`No link matching ${match} in "${msg.subject}". Links: ${all.map((l) => `${l.text}→${l.href}`).join(" | ")}`);
    return hit.href;
  }

  /** Links grouped by host, e.g. { "www.example.com": [...], "click.mail.example.com": [...] }. */
  linksByHost(msg: Message): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const l of this.links(msg)) {
      if (!l.href || !/^https?:/i.test(l.href)) continue;
      const host = new URL(l.href).host;
      (out[host] ??= []).push(l.href);
    }
    return out;
  }

  /** UTM tracking params of a link, e.g. { utm_source: "email", utm_campaign: "welcome" }. */
  utm(href: string): Record<string, string> {
    return Object.fromEntries([...new URL(href).searchParams].filter(([k]) => k.startsWith("utm_")));
  }

  /**
   * Links that should not ship: plain http, localhost / IPs / *.local, test or staging hosts in
   * a prod email, empty or "#" hrefs, and hosts outside `allowedHosts` when given.
   */
  unsafeLinks(msg: Message, allowedHosts?: string[]): { href: string; reason: string }[] {
    const out: { href: string; reason: string }[] = [];
    const allowed = allowedHosts?.map((h) => h.toLowerCase());
    for (const l of [...(msg.html?.links ?? []), ...(msg.text?.links ?? [])]) {
      const href = (l.href ?? "").trim();
      if (!href || href === "#") { out.push({ href, reason: `empty link "${l.text ?? ""}"` }); continue; }
      if (/^(mailto:|tel:|sms:)/i.test(href)) continue;
      let url: URL;
      try { url = new URL(href); } catch { out.push({ href, reason: "not a valid URL" }); continue; }
      const host = url.hostname.toLowerCase();
      if (url.protocol === "http:") out.push({ href, reason: "not https" });
      if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$|\.internal$/.test(host)) out.push({ href, reason: "internal host" });
      if (allowed && !allowed.some((h) => host === h || host.endsWith(`.${h}`))) out.push({ href, reason: `host ${host} not allowed` });
    }
    return out;
  }

  /** Query parameter from a link, e.g. token from ?token=abc. */
  linkParam(msg: Message, match: string | RegExp, param: string): string {
    const v = new URL(this.link(msg, match)).searchParams.get(param);
    if (v === null) throw new Error(`Link ${match} has no "${param}" parameter.`);
    return v;
  }

  /** Codes Mailosaur extracted (HTML part, then text). */
  codes(msg: Message): string[] {
    return [...(msg.html?.codes ?? []), ...(msg.text?.codes ?? [])].map((c) => c.value ?? "").filter(Boolean);
  }

  /** First extracted code; falls back to `pattern` (default 4–8 digits) on the plain text. */
  code(msg: Message, pattern: RegExp = /\b\d{4,8}\b/): string {
    const c = this.codes(msg)[0] ?? this.plainText(msg).match(pattern)?.[0];
    if (!c) throw new Error(`No code in "${msg.subject}": ${this.plainText(msg).slice(0, 200)}`);
    return c;
  }

  /** First capture group (or whole match) of `pattern` in the plain text. */
  extract(msg: Message, pattern: RegExp): string {
    const m = this.plainText(msg).match(pattern);
    if (!m) throw new Error(`${pattern} not found in "${msg.subject}".`);
    return m[1] ?? m[0];
  }

  images(msg: Message): { src: string; alt: string }[] {
    return (msg.html?.images ?? []).map((i) => ({ src: i.src ?? "", alt: i.alt ?? "" }));
  }

  /** Remote 1×1 / tracking-style images (open-tracking pixels, web beacons). */
  trackingPixels(msg: Message): string[] {
    const body = this.htmlBody(msg);
    const tiny = [...body.matchAll(/<img\b[^>]*>/gi)]
      .map((m) => m[0])
      .filter((tag) => /\b(width|height)\s*=\s*["']?[01]["'\s>]/i.test(tag) || /display\s*:\s*none/i.test(tag))
      .map((tag) => tag.match(/\bsrc\s*=\s*["']([^"']+)/i)?.[1] ?? "")
      .filter(Boolean);
    const named = this.images(msg).map((i) => i.src).filter((s) => /(open|track|pixel|beacon|\/o\.gif|\/t\.gif)/i.test(s));
    return [...new Set([...tiny, ...named])];
  }

  /** Renders the HTML body in a Playwright page so you can assert with locators. */
  async render(page: Page, msg: Message): Promise<void> {
    await page.setContent(this.htmlBody(msg) || `<pre>${this.textBody(msg)}</pre>`, { waitUntil: "load" });
  }

  /**
   * Text with the per-send parts replaced (codes, links, emails, dates, long numbers, ids), so
   * the template can be compared with expect(...).toMatchSnapshot().
   */
  stableText(msg: Message): string {
    return this.plainText(msg)
      .replace(/https?:\/\/\S+/g, "<url>")
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>")
      .replace(/\b\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?\b/g, "<date>")
      .replace(/\b(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})\b/g, "<date>")
      .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2},? \d{4}\b/g, "<date>")
      .replace(/\b\d{1,2}:\d{2}(:\d{2})?\s?(AM|PM)?\b/gi, "<time>")
      .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
      .replace(/\b\d{4,}\b/g, "<n>");
  }

  /**
   * Everything wrong with an email's template in one list: unreplaced placeholders, empty subject,
   * missing parts, unsafe links, images without alt, oversize HTML, missing unsubscribe.
   * expect(mail.templateIssues(msg)).toEqual([])
   */
  templateIssues(msg: Message, opts: TemplateCheckOptions = {}): string[] {
    const issues: string[] = [];
    const subject = msg.subject ?? "";
    const text = `${subject}\n${this.plainText(msg)}`;
    for (const p of [...DEFAULT_PLACEHOLDERS, ...(opts.placeholders ?? [])]) {
      const m = text.match(p);
      if (m) issues.push(`placeholder or bad merge value: "${m[0]}"`);
    }
    for (const l of this.links(msg)) {
      const m = (l.href ?? "").match(/\{\{[^}]*\}\}|%7B%7B|\$%7B|undefined|null(?=[/?&#]|$)/i);
      if (m) issues.push(`link has a bad merge value: ${l.href}`);
    }
    if (!subject.trim()) issues.push("empty subject");
    if (msg.type !== "SMS") {
      if (!msg.html?.body) issues.push("no HTML part");
      if ((opts.requireTextPart ?? true) && !msg.text?.body) issues.push("no text/plain part");
      const bytes = Buffer.byteLength(msg.html?.body ?? "", "utf8");
      const max = opts.maxHtmlBytes ?? 102_000;
      if (bytes > max) issues.push(`HTML is ${bytes} bytes (Gmail clips above ~${max})`);
      for (const src of this.imagesMissingAlt(msg)) if (!this.trackingPixels(msg).includes(src)) issues.push(`image without alt: ${src}`);
      if (opts.requireUnsubscribe && !this.header(msg, "List-Unsubscribe")) issues.push("no List-Unsubscribe header");
    }
    for (const u of this.unsafeLinks(msg, opts.allowedHosts)) issues.push(`link ${u.reason}: ${u.href}`);
    return [...new Set(issues)];
  }

  // ───────────────────────────── attachments and raw source

  attachmentNames(msg: Message): string[] {
    return (msg.attachments ?? []).map((a) => a.fileName ?? "");
  }

  /** Name, type, size and whether it is an inline (cid:) image rather than a real attachment. */
  attachmentInfo(msg: Message): AttachmentInfo[] {
    const body = this.htmlBody(msg);
    return (msg.attachments ?? []).map((a) => ({
      id: a.id,
      fileName: a.fileName ?? "",
      contentType: a.contentType ?? "",
      length: a.length ?? 0,
      contentId: a.contentId,
      inline: !!a.contentId && body.includes(`cid:${a.contentId.replace(/^<|>$/g, "")}`),
    }));
  }

  /** Real attachments only (inline cid: images excluded). */
  realAttachments(msg: Message): AttachmentInfo[] {
    return this.attachmentInfo(msg).filter((a) => !a.inline);
  }

  async attachmentBase64(msg: Message, fileName: string | RegExp): Promise<string> {
    return (await this.attachment(msg, fileName)).toString("base64");
  }

  /** Builds an attachment for create/reply/send from a file on disk. */
  fileAttachment(filePath: string, contentType = guessType(filePath)): OutgoingAttachment {
    return { fileName: path.basename(filePath), contentType, content: fs.readFileSync(filePath).toString("base64") };
  }

  /** Builds an attachment from text or bytes. */
  bufferAttachment(fileName: string, data: string | Buffer, contentType = guessType(fileName)): OutgoingAttachment {
    return { fileName, contentType, content: Buffer.from(data).toString("base64") };
  }

  async attachment(msg: Message, fileName: string | RegExp): Promise<Buffer> {
    const a = (msg.attachments ?? []).find((x) => (typeof fileName === "string" ? x.fileName === fileName : fileName.test(x.fileName ?? "")));
    if (!a) throw new Error(`No attachment ${fileName} in "${msg.subject}". Has: ${this.attachmentNames(msg).join(", ")}`);
    return this.client.files.getAttachment(a.id);
  }

  async saveAttachment(msg: Message, fileName: string | RegExp, dir: string): Promise<string> {
    const buf = await this.attachment(msg, fileName);
    const name = typeof fileName === "string" ? fileName : (msg.attachments ?? []).find((x) => fileName.test(x.fileName ?? ""))?.fileName ?? "attachment";
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, name);
    fs.writeFileSync(file, buf);
    return file;
  }

  /** Full raw message (.eml). */
  async eml(msg: Message): Promise<Buffer> {
    return this.client.files.getEmail(msg.id!);
  }

  // ───────────────────────────── quality checks

  /** Requests every link (GET, no redirects followed past 5) and reports status. */
  async checkLinks(request: APIRequestContext, msg: Message, opts: { skip?: RegExp } = {}): Promise<LinkCheck[]> {
    const skip = opts.skip ?? /^(mailto:|tel:|#)/i;
    const out: LinkCheck[] = [];
    for (const l of this.links(msg)) {
      if (!l.href || skip.test(l.href)) continue;
      const res = await request.get(l.href, { maxRedirects: 5, failOnStatusCode: false }).catch(() => undefined);
      const status = res?.status() ?? 0;
      out.push({ href: l.href, text: l.text, status, ok: status > 0 && status < 400 });
    }
    return out;
  }

  /** Requests every image src and reports status. */
  async checkImages(request: APIRequestContext, msg: Message): Promise<LinkCheck[]> {
    const out: LinkCheck[] = [];
    for (const img of this.images(msg)) {
      if (!/^https?:/i.test(img.src)) continue;
      const res = await request.get(img.src, { failOnStatusCode: false }).catch(() => undefined);
      const status = res?.status() ?? 0;
      out.push({ href: img.src, text: img.alt, status, ok: status > 0 && status < 400 });
    }
    return out;
  }

  /** Images with no alt text. */
  imagesMissingAlt(msg: Message): string[] {
    return this.images(msg).filter((i) => !i.alt.trim()).map((i) => i.src);
  }

  /** SpamAssassin score: lower is better, above 5 is usually spam. */
  async spamScore(msg: Message): Promise<number> {
    return (await this.client.analysis.spam(msg.id!)).score ?? 0;
  }

  async deliverability(msg: Message): Promise<DeliverabilityReport> {
    return this.client.analysis.deliverability(msg.id!);
  }

  /** SPF, DKIM and DMARC results in one object, e.g. { spf: "Pass", dkim: ["Pass"], dmarc: "Pass" }. */
  async authResults(msg: Message): Promise<{ spf?: string; dkim: string[]; dmarc?: string }> {
    const r = await this.deliverability(msg);
    return { spf: r.spf?.result, dkim: (r.dkim ?? []).map((d) => d.result), dmarc: r.dmarc?.result };
  }

  /** Spam score plus the SpamAssassin rules that fired, worst first. */
  async spamReport(msg: Message): Promise<{ score: number; rules: { rule: string; score: number; description: string }[] }> {
    const r = await this.client.analysis.spam(msg.id!);
    const rules = (r.spamFilterResults?.spamAssassin ?? [])
      .map((x) => ({ rule: x.rule ?? "", score: x.score ?? 0, description: x.description ?? "" }))
      .sort((a, b) => b.score - a.score);
    return { score: r.score ?? 0, rules };
  }

  /** Block lists that list the sending server (empty array = clean). */
  async blockListHits(msg: Message): Promise<string[]> {
    const r = await this.deliverability(msg);
    return (r.blockLists ?? []).filter((b) => !/pass|not ?listed|ok/i.test(b.result)).map((b) => `${b.name}: ${b.result}`);
  }

  /**
   * Deliverability problems as a list: failed SPF/DKIM/DMARC, block lists, scripts/iframes/embeds,
   * short URLs, missing alt, missing List-Unsubscribe, high spam score.
   */
  async deliverabilityIssues(msg: Message, opts: { maxSpamScore?: number; requireUnsubscribe?: boolean } = {}): Promise<string[]> {
    const r = await this.deliverability(msg);
    const issues: string[] = [];
    const bad = (v?: string) => !!v && !/^pass$/i.test(v);
    if (bad(r.spf?.result)) issues.push(`SPF ${r.spf?.result}: ${r.spf?.description}`);
    for (const d of r.dkim ?? []) if (bad(d.result)) issues.push(`DKIM ${d.result}: ${d.description}`);
    if (bad(r.dmarc?.result)) issues.push(`DMARC ${r.dmarc?.result}: ${r.dmarc?.description}`);
    for (const b of r.blockLists ?? []) if (!/pass|not ?listed|ok/i.test(b.result)) issues.push(`block list ${b.name}: ${b.result}`);
    const c = r.content;
    if (c?.script) issues.push("contains <script>");
    if (c?.iframe) issues.push("contains <iframe>");
    if (c?.embed || c?.object) issues.push("contains <embed>/<object>");
    if (c?.shortUrls) issues.push("uses URL shorteners");
    if (c?.missingAlt) issues.push("images missing alt text");
    if (opts.requireUnsubscribe && c?.missingListUnsubscribe) issues.push("missing List-Unsubscribe");
    const score = r.spamAssassin?.score;
    if (typeof score === "number" && score > (opts.maxSpamScore ?? 5)) issues.push(`spam score ${score}`);
    return issues;
  }

  // ───────────────────────────── previews (email client screenshots, plan-dependent)

  async emailClients(): Promise<string[]> {
    const r = await this.client.previews.listEmailClients();
    return (r.items ?? []).map((c) => c.label ?? "").filter(Boolean);
  }

  async generatePreviews(msg: Message, clients: string[]): Promise<PreviewListResult> {
    return this.client.messages.generatePreviews(msg.id!, { emailClients: clients });
  }

  async savePreviews(msg: Message, clients: string[], dir: string): Promise<string[]> {
    const res = await this.generatePreviews(msg, clients);
    fs.mkdirSync(dir, { recursive: true });
    const files: string[] = [];
    for (const p of res.items ?? []) {
      const file = path.join(dir, `${p.emailClient ?? p.id}.png`);
      fs.writeFileSync(file, await this.client.files.getPreview(p.id!));
      files.push(file);
    }
    return files;
  }

  // ───────────────────────────── sending, forwarding, replying

  /**
   * Creates a message in the inbox (send: false), or sends one out (send: true, `to` must be a
   * verified external address). Use it to seed test data or test inbound-email features.
   */
  async create(options: Omit<MessageCreateOptions, "attachments"> & { attachments?: OutgoingAttachment[] }): Promise<Message> {
    return this.track(await this.client.messages.create(this.serverId, options as MessageCreateOptions));
  }

  /** Sends an email from the inbox to a verified external address. */
  async send(to: string, subject: string, body: { text?: string; html?: string; cc?: string; attachments?: OutgoingAttachment[] }): Promise<Message> {
    return this.create({ to, subject, send: true, ...body });
  }

  /** Forwards a message to a verified address. */
  async forward(msg: Message, to: string, opts: Omit<MessageForwardOptions, "to"> = {}): Promise<Message> {
    return this.client.messages.forward(msg.id!, { to, ...opts });
  }

  /** Replies to the sender. For testing reply handling (support tickets, reply-to-confirm). */
  async reply(msg: Message, opts: Omit<MessageReplyOptions, "attachments"> & { attachments?: OutgoingAttachment[] }): Promise<Message> {
    return this.client.messages.reply(msg.id!, opts as MessageReplyOptions);
  }

  // ───────────────────────────── virtual security devices (authenticator-app OTP)

  async createDevice(name: string, sharedSecret: string): Promise<Device> {
    return this.client.devices.create({ name, sharedSecret });
  }

  /** Current TOTP for a device id, or for a raw shared secret / otpauth:// URI. */
  async otp(deviceIdOrSecret: string): Promise<string> {
    const r = await this.client.devices.otp(deviceIdOrSecret);
    if (!r.code) throw new Error("Mailosaur returned no OTP code.");
    return r.code;
  }

  async deleteDevice(id: string): Promise<void> {
    await this.client.devices.del(id);
  }

  async devices(): Promise<Device[]> {
    return (await this.client.devices.list()).items ?? [];
  }

  /** Device by name, or undefined. */
  async deviceByName(name: string): Promise<Device | undefined> {
    return (await this.devices()).find((d) => d.name === name);
  }

  // ───────────────────────────── servers (inboxes) and usage — need an account key

  async servers(): Promise<Server[]> {
    return (await this.client.servers.list()).items ?? [];
  }

  /** The current inbox (or another by id): name, users, message count. */
  async server(id = this.serverId): Promise<Server> {
    return this.client.servers.get(id);
  }

  async renameServer(name: string, id = this.serverId): Promise<Server> {
    const s = await this.client.servers.get(id);
    return this.client.servers.update(id, { ...s, name });
  }

  /** Message count in the inbox (all time, not just since the test started). */
  async messageCount(): Promise<number> {
    return (await this.server()).messages ?? 0;
  }

  async createServer(name: string): Promise<Server> {
    return this.client.servers.create({ name });
  }

  async deleteServer(id: string): Promise<void> {
    await this.client.servers.del(id);
  }

  /** SMTP/POP3 password of the inbox, for sending into it with a mail client. */
  async smtpPassword(): Promise<string> {
    return this.client.servers.getPassword(this.serverId);
  }

  async usage(): Promise<UsageAccountLimits> {
    return this.client.usage.limits();
  }

  /** Recent usage records (emails and SMS per period). */
  async usageTransactions(): Promise<UsageTransaction[]> {
    return (await this.client.usage.transactions()).items ?? [];
  }

  /** Remaining email and SMS allowance, e.g. to skip a suite before the plan runs out. */
  async remaining(): Promise<{ email?: number; sms?: number }> {
    const u = await this.usage();
    const left = (x?: { limit?: number; current?: number }) => (x?.limit != null ? x.limit - (x.current ?? 0) : undefined);
    return { email: left(u.email), sms: left(u.sms) };
  }

  // ───────────────────────────── reporting and cleanup

  /** Attaches subject, addresses and the HTML body of each message read to the Playwright report. */
  async attachToReport(testInfo: TestInfo): Promise<void> {
    for (const [i, m] of this.read.entries()) {
      const head = `Subject: ${m.subject}\nFrom: ${this.fromAddress(m)}\nTo: ${this.toAddresses(m).join(", ")}\nReceived: ${m.received}\n\n`;
      await testInfo.attach(`email-${i + 1}.txt`, { body: head + this.plainText(m), contentType: "text/plain" });
      if (m.html?.body) await testInfo.attach(`email-${i + 1}.html`, { body: m.html.body, contentType: "text/html" });
    }
  }

  async deleteMessage(id: string): Promise<void> {
    await this.client.messages.del(id);
  }

  /** Deletes only the messages this instance read. */
  async cleanup(): Promise<void> {
    const ids = [...new Set(this.read.map((m) => m.id).filter(Boolean) as string[])];
    await Promise.all(ids.map((id) => this.client.messages.del(id).catch(() => undefined)));
    this.read.length = 0;
  }

  /** Empties the whole inbox. Refuses unless MAILOSAUR_ALLOW_PURGE=1 (other tests may be using it). */
  async purgeInbox(): Promise<void> {
    if (process.env.MAILOSAUR_ALLOW_PURGE !== "1") throw new Error("purgeInbox is off. Set MAILOSAUR_ALLOW_PURGE=1 to allow it.");
    await this.client.messages.deleteAll(this.serverId);
  }

  // ───────────────────────────── internals

  private async waitFor(to: string, q: MailQuery): Promise<Message> {
    try {
      return this.track(await this.client.messages.get(this.serverId, this.criteria(to, q), this.options(q)));
    } catch (e) {
      const recent = await this.search(to).catch(() => []);
      const seen = recent.length ? ` Received for this address: ${recent.map((r) => `"${r.subject}"`).join(", ")}.` : " Nothing received for this address.";
      throw new Error(`${(e as Error).message}${seen}`);
    }
  }

  private criteria(to: string | undefined, q: MailQuery) {
    return { sentTo: to, subject: q.subject, body: q.body, sentFrom: q.from, match: q.match };
  }

  private options(q: MailQuery) {
    return { timeout: q.timeoutMs ?? this.defaultTimeout, receivedAfter: q.receivedAfter ?? this.since };
  }

  private track(m: Message): Message {
    this.read.push(m);
    return m;
  }
}

/** Readable message for Mailosaur HTTP errors (bad key, wrong server id, plan limits). */
export function describeMailosaurError(e: unknown): string {
  const err = e as { message?: string; httpStatusCode?: number | null; httpResponseBody?: string | null };
  const hint: Record<number, string> = {
    400: "bad request: check the search criteria or options",
    401: "API key rejected: check MAILOSAUR_API_KEY",
    403: "not allowed: this key or plan cannot use this feature (account key needed for servers/devices/usage?)",
    404: "not found: check MAILOSAUR_SERVER_ID or the message id",
    429: "rate limited: slow down or reduce parallel workers",
  };
  const code = err.httpStatusCode ?? undefined;
  return [err.message, code ? `HTTP ${code}${hint[code] ? ` (${hint[code]})` : ""}` : "", err.httpResponseBody ?? ""].filter(Boolean).join(" | ");
}

function guessType(file: string): string {
  const ext = path.extname(file).toLowerCase();
  const types: Record<string, string> = {
    ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
    ".csv": "text/csv", ".txt": "text/plain", ".html": "text/html", ".json": "application/json", ".zip": "application/zip",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".ics": "text/calendar",
  };
  return types[ext] ?? "application/octet-stream";
}

