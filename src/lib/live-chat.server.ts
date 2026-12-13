/**
 * Live Chat ↔ Telegram bridge — server-only.
 *
 * Visitor (website widget, human mode) ⇄ admin (Telegram bot).
 *
 * ─── How it works ───────────────────────────────────────────────────────
 * Visitor → admin:
 *   Widget POSTs to /api/public/live-chat → the message is stored in
 *   live_chat_messages (sender 'visitor') → this module sends it to the
 *   admin Telegram chat with a short id (#a1b2c3d4, first 8 chars of the
 *   conversation uuid) so the admin can answer it.
 * Admin → visitor:
 *   Admin replies to that Telegram message (reply/quote) or sends
 *   `/reply <short-id> <text>` → the webhook (handleTelegramUpdate in
 *   telegram-bot.server.ts) calls insertAdminLiveChatMessage() here →
 *   stored as sender 'admin' → the widget picks it up on its 3s poll.
 *   `/chats` lists open conversations, `/close <short-id>` closes one.
 *
 * ─── Token safety ───────────────────────────────────────────────────────
 * The bot token is NEVER stored in app_config or any DB table and is
 * NEVER sent to the browser. It comes only from the Vercel env var
 * TELEGRAM_BOT_TOKEN (same as the existing payment bot). This module
 * reads that env var directly and calls api.telegram.org server-side.
 * It does NOT import telegram-bot.server.ts (that module imports this
 * one for the webhook handlers — one direction only, no cycle).
 *
 * ─── Admin chat resolution ──────────────────────────────────────────────
 * 1. TELEGRAM_ADMIN_CHAT_ID env var wins when set (existing behaviour).
 * 2. Otherwise the chat id linked by pairing: admin creates a one-time
 *    code in Admin → Telegram → Live Chat, then sends `/start <code>`
 *    to the bot; the webhook verifies the code hash and writes the
 *    single live_chat_admin_link row (id = 1).
 * The pairing code itself is stored only as a sha256 hash, expires
 * after 15 minutes and is single-use.
 */
import { createHash, randomBytes } from "node:crypto";
import { createAppDbAdminClient } from "@/lib/app-db.server";

const supabaseAdmin = createAppDbAdminClient();

export type LiveChatMessageRow = {
  id: string;
  conversation_id: string;
  sender: "visitor" | "admin";
  text: string;
  created_at: string;
};

export type LiveChatConversationRow = {
  id: string;
  guest_session_id: string;
  user_id: string | null;
  status: "open" | "closed";
  created_at: string;
  updated_at: string;
  last_admin_reply_at: string | null;
};

const DB_TIMEOUT_MS = 5000;
const MAX_TEXT_LEN = 2000;
/** 8 hex chars — the short id shown to the admin in Telegram. */
const SHORT_ID_LEN = 8;

function timeoutSignal(): AbortSignal {
  return AbortSignal.timeout(DB_TIMEOUT_MS);
}

export function getLiveChatBotToken(): string {
  return getResolvedTelegramConfig().token;
}

/** Short id the admin sees in Telegram: first 8 chars of the uuid. */
export function shortId(conversationId: string): string {
  return conversationId.replace(/-/g, "").slice(0, SHORT_ID_LEN);
}

function isValidShortId(value: string): boolean {
  return /^[0-9a-f]{8}$/i.test(value);
}

/**
 * The Telegram chat id that receives visitor messages.
 * Server env or encrypted admin config wins; otherwise the pairing-linked chat.
 * Returns null when the bot is not linked to any admin chat yet.
 */
export async function resolveLiveChatAdminChatId(): Promise<string | null> {
  const configuredChatId = getResolvedTelegramConfig().adminChatId;
  if (configuredChatId) return configuredChatId;
  try {
    const { data } = await supabaseAdmin
      .from("live_chat_admin_link" as never)
      .select("telegram_chat_id")
      .eq("id", 1)
      .abortSignal(timeoutSignal())
      .maybeSingle();
    const row = data as unknown as { telegram_chat_id?: string } | null;
    return row?.telegram_chat_id?.trim() || null;
  } catch (e) {
    console.warn("[live-chat] admin link lookup failed:", e instanceof Error ? e.message : String(e));
    return null;
  }
}

export async function isLiveChatConfigured(): Promise<{
  configured: boolean;
  hasToken: boolean;
  hasAdminChat: boolean;
}> {
  const hasToken = Boolean(getLiveChatBotToken());
  const hasAdminChat = (await resolveLiveChatAdminChatId()) !== null;
  return { configured: hasToken && hasAdminChat, hasToken, hasAdminChat };
}

// ─── Telegram Bot API (server-side only) ──────────────────────────────────

async function callTelegramBotApi(
  method: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const token = getLiveChatBotToken();
  if (!token) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
    } | null;
    if (res.ok && body?.ok) return true;
    console.error(
      `[live-chat] telegram ${method} failed [${res.status}]: ${body?.description ?? "unknown"}`,
    );
    return false;
  } catch (e) {
    console.error("[live-chat] telegram api error", e);
    return false;
  }
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Forward one visitor message to the admin Telegram chat. Returns false
 * (never throws) when the bot is not linked or Telegram rejects the send —
 * the message is already stored in Supabase either way, so the caller can
 * tell the visitor honestly instead of claiming it was delivered.
 */
export async function notifyAdminOfVisitorMessage(
  conversationId: string,
  text: string,
): Promise<boolean> {
  const adminChatId = await resolveLiveChatAdminChatId();
  if (!adminChatId) return false;
  const body = [
    `💬 <b>লাইভ চ্যাট #${shortId(conversationId)}</b> — নতুন মেসেজ`,
    "",
    escapeHtml(text),
    "",
    "উত্তর দিতে এই মেসেজে <b>reply</b> করুন, অথবা লিখুন:",
    `<code>/reply ${shortId(conversationId)} আপনার উত্তর</code>`,
  ].join("\n");
  return callTelegramBotApi("sendMessage", {
    chat_id: adminChatId,
    text: body,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });
}

/** Tell the admin (Telegram) that their reply reached the visitor's chat. */
export async function confirmAdminReplySent(short: string): Promise<void> {
  const adminChatId = await resolveLiveChatAdminChatId();
  if (!adminChatId) return;
  await callTelegramBotApi("sendMessage", {
    chat_id: adminChatId,
    text: `✅ উত্তর পাঠানো হয়েছে (লাইভ চ্যাট #${short}) — ভিজিটর তার চ্যাটে দেখতে পাবেন।`,
    disable_web_page_preview: true,
  });
}

// ─── Conversations & messages (service-role only) ─────────────────────────

function toMessageRow(row: unknown): LiveChatMessageRow | null {
  const r = row as Record<string, unknown> | null;
  if (!r || typeof r.id !== "string" || typeof r.text !== "string") return null;
  return {
    id: r.id,
    conversation_id: String(r.conversation_id ?? ""),
    sender: r.sender === "admin" ? "admin" : "visitor",
    text: r.text,
    created_at: String(r.created_at ?? ""),
  };
}

function toConversationRow(row: unknown): LiveChatConversationRow | null {
  const r = row as Record<string, unknown> | null;
  if (!r || typeof r.id !== "string") return null;
  return {
    id: r.id,
    guest_session_id: String(r.guest_session_id ?? ""),
    user_id: (r.user_id as string | null) ?? null,
    status: r.status === "closed" ? "closed" : "open",
    created_at: String(r.created_at ?? ""),
    updated_at: String(r.updated_at ?? ""),
    last_admin_reply_at: (r.last_admin_reply_at as string | null) ?? null,
  };
}

/** The visitor's latest open conversation, or null. Guest id is server-checked. */
export async function findOpenConversationForGuest(
  guestSessionId: string,
): Promise<LiveChatConversationRow | null> {
  const { data } = await supabaseAdmin
    .from("live_chat_conversations" as never)
    .select("id,guest_session_id,user_id,status,created_at,updated_at,last_admin_reply_at")
    .eq("guest_session_id", guestSessionId)
    .eq("status", "open")
    .order("updated_at", { ascending: false })
    .limit(1)
    .abortSignal(timeoutSignal())
    .maybeSingle();
  return toConversationRow(data);
}

export async function createConversationForGuest(
  guestSessionId: string,
  userId: string | null,
): Promise<LiveChatConversationRow | null> {
  const { data } = await supabaseAdmin
    .from("live_chat_conversations" as never)
    .insert({ guest_session_id: guestSessionId, user_id: userId, status: "open" } as never)
    .select("id,guest_session_id,user_id,status,created_at,updated_at,last_admin_reply_at")
    .abortSignal(timeoutSignal())
    .single();
  return toConversationRow(data);
}

/** Messages of one conversation — only call after verifying guest ownership. */
export async function listMessages(conversationId: string): Promise<LiveChatMessageRow[]> {
  const { data } = await supabaseAdmin
    .from("live_chat_messages" as never)
    .select("id,conversation_id,sender,text,created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(200)
    .abortSignal(timeoutSignal());
  return ((data ?? []) as unknown[]).map(toMessageRow).filter((m): m is LiveChatMessageRow => m !== null);
}

export async function insertVisitorMessage(
  conversationId: string,
  text: string,
): Promise<LiveChatMessageRow | null> {
  const clean = text.trim().slice(0, MAX_TEXT_LEN);
  const { data } = await supabaseAdmin
    .from("live_chat_messages" as never)
    .insert({ conversation_id: conversationId, sender: "visitor", text: clean } as never)
    .select("id,conversation_id,sender,text,created_at")
    .abortSignal(timeoutSignal())
    .single();
  await supabaseAdmin
    .from("live_chat_conversations" as never)
    .update({ updated_at: new Date().toISOString() } as never)
    .eq("id", conversationId)
    .abortSignal(timeoutSignal());
  return toMessageRow(data);
}

/** Admin reply from Telegram → stored as sender 'admin'. */
export async function insertAdminLiveChatMessage(
  conversationId: string,
  text: string,
): Promise<LiveChatMessageRow | null> {
  const clean = text.trim().slice(0, MAX_TEXT_LEN);
  if (!clean) return null;
  const { data } = await supabaseAdmin
    .from("live_chat_messages" as never)
    .insert({ conversation_id: conversationId, sender: "admin", text: clean } as never)
    .select("id,conversation_id,sender,text,created_at")
    .abortSignal(timeoutSignal())
    .single();
  const now = new Date().toISOString();
  await supabaseAdmin
    .from("live_chat_conversations" as never)
    .update({ updated_at: now, last_admin_reply_at: now } as never)
    .eq("id", conversationId)
    .abortSignal(timeoutSignal());
  return toMessageRow(data);
}

/** Find an open conversation by its 8-char short id (admin typed it in Telegram). */
export async function findConversationByShortId(
  short: string,
): Promise<LiveChatConversationRow | null> {
  if (!isValidShortId(short)) return null;
  const { data } = await supabaseAdmin
    .from("live_chat_conversations" as never)
    .select("id,guest_session_id,user_id,status,created_at,updated_at,last_admin_reply_at")
    .eq("status", "open")
    .order("updated_at", { ascending: false })
    .limit(50)
    .abortSignal(timeoutSignal());
  const rows = ((data ?? []) as unknown[])
    .map(toConversationRow)
    .filter((r): r is LiveChatConversationRow => r !== null);
  return rows.find((r) => shortId(r.id).toLowerCase() === short.toLowerCase()) ?? null;
}

export async function listOpenLiveChatConversations(
  limit = 10,
): Promise<Array<{ conversation: LiveChatConversationRow; lastMessage: string | null }>> {
  const { data } = await supabaseAdmin
    .from("live_chat_conversations" as never)
    .select("id,guest_session_id,user_id,status,created_at,updated_at,last_admin_reply_at")
    .eq("status", "open")
    .order("updated_at", { ascending: false })
    .limit(limit)
    .abortSignal(timeoutSignal());
  const rows = ((data ?? []) as unknown[])
    .map(toConversationRow)
    .filter((r): r is LiveChatConversationRow => r !== null);
  const out: Array<{ conversation: LiveChatConversationRow; lastMessage: string | null }> = [];
  for (const row of rows) {
    const msgs = await listMessages(row.id);
    out.push({ conversation: row, lastMessage: msgs[msgs.length - 1]?.text ?? null });
  }
  return out;
}

export async function closeLiveChatConversation(conversationId: string): Promise<boolean> {
  const { error } = await supabaseAdmin
    .from("live_chat_conversations" as never)
    .update({ status: "closed", updated_at: new Date().toISOString() } as never)
    .eq("id", conversationId)
    .abortSignal(timeoutSignal());
  return !error;
}

// ─── Pairing: /start <code> ───────────────────────────────────────────────

const PAIRING_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L

function hashPairingCode(code: string): string {
  return createHash("sha256").update(code.replace(/[^A-Z0-9]/gi, "").toUpperCase()).digest("hex");
}

/**
 * Create a one-time pairing code (admin panel shows it once).
 * Old unused codes are cleared first so only one valid code exists.
 * The plain code is returned ONLY here — the DB stores just its hash.
 */
export async function createLiveChatPairingCode(
  createdBy: string | null,
): Promise<{ code: string; expiresAt: string }> {
  let code = "";
  const bytes = randomBytes(8);
  for (let i = 0; i < 8; i++) {
    code += CODE_ALPHABET[(bytes[i] as number) % CODE_ALPHABET.length];
  }
  const display = `${code.slice(0, 4)}-${code.slice(4)}`;
  const expiresAt = new Date(Date.now() + PAIRING_CODE_TTL_MS).toISOString();
  await supabaseAdmin
    .from("live_chat_pairing_codes" as never)
    .delete()
    .is("used_at", null)
    .abortSignal(timeoutSignal());
  const { error } = await supabaseAdmin
    .from("live_chat_pairing_codes" as never)
    .insert({ code_hash: hashPairingCode(code), expires_at: expiresAt, created_by: createdBy } as never)
    .abortSignal(timeoutSignal());
  if (error) throw new Error(`Could not create pairing code: ${error.message}`);
  return { code: display, expiresAt };
}

/**
 * Verify a /start <code> from Telegram and link that chat as the admin
 * chat. Returns the linked chat id on success, null when the code is
 * wrong, expired or already used. The code is marked used either way
 * it is consumed once (only a matching unused code links).
 */
export async function verifyPairingCodeAndLink(
  rawCode: string,
  telegramChatId: string,
): Promise<{ linked: boolean; reason?: string }> {
  const hash = hashPairingCode(rawCode);
  const { data } = await supabaseAdmin
    .from("live_chat_pairing_codes" as never)
    .select("id,expires_at,used_at")
    .eq("code_hash", hash)
    .abortSignal(timeoutSignal())
    .maybeSingle();
  const row = data as unknown as { id: string; expires_at: string; used_at: string | null } | null;
  if (!row) return { linked: false, reason: "code_not_found" };
  if (row.used_at) return { linked: false, reason: "code_used" };
  if (new Date(row.expires_at).getTime() < Date.now())
    return { linked: false, reason: "code_expired" };
  const now = new Date().toISOString();
  await supabaseAdmin
    .from("live_chat_pairing_codes" as never)
    .update({ used_at: now } as never)
    .eq("id", row.id)
    .abortSignal(timeoutSignal());
  const { error } = await supabaseAdmin
    .from("live_chat_admin_link" as never)
    .upsert(
      { id: 1, telegram_chat_id: telegramChatId, linked_via: "pairing", linked_at: now, updated_at: now } as never,
      { onConflict: "id" },
    )
    .abortSignal(timeoutSignal());
  if (error) return { linked: false, reason: "link_failed" };
  return { linked: true };
}
