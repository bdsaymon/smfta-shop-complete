/**
 * SMFTA SHOP Telegram admin bot — server-only.
 *
 * ─── সেটআপ (একবার করলেই হবে) ─────────────────────────────────────────────
 * 1. Telegram-এ @BotFather → /newbot → বটের নাম দিন → BotFather যে token দেয়
 *    সেটা কপি করুন (কাউকে দেখাবেন না, কোডে লিখবেন না)।
 * 2. Vercel → Project → Settings → Environment Variables-এ বসান:
 *      TELEGRAM_BOT_TOKEN=<BotFather-এর token>
 *      TELEGRAM_ADMIN_CHAT_ID=<আপনার নিজের Telegram chat id, শুধু সংখ্যা>
 *      TELEGRAM_WEBHOOK_SECRET=<যেকোনো র‍্যান্ডম স্ট্রিং — ঐচ্ছিক, তবে সুপারিশ করা হয়>
 *    (Redeploy করতে হবে, নইলে নতুন env কাজ করবে না।)
 * 3. Webhook সেট করুন (deploy-এর পর একবার):
 *      curl "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook?url=https://<domain>/api/telegram-webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>"
 *    Secret না বসালে `&secret_token=…` অংশটা বাদ দিন।
 * 4. আপনার chat id জানতে: বটকে /start পাঠান — বট শুধু অ্যাডমিনকে উত্তর দেয়,
 *    তবে প্রত্যাখ্যান বার্তায় আপনার chat id দেখিয়ে দেয়, সেটা env-এ বসালেই হবে।
 *
 * ─── নিয়ম ───────────────────────────────────────────────────────────────
 * - Token + admin chat id শুধু env থেকে আসে (TELEGRAM_BOT_TOKEN /
 *   TELEGRAM_ADMIN_CHAT_ID)। app_config-এ সেভ করা পুরনো bot token এই বট
 *   পড়ে না — ওটা শুধু পুরনো অর্ডার-নোটিফায়ার (telegram-notify.functions.ts)
 *   ব্যবহার করে।
 * - Token না থাকলে বট বন্ধ থাকে (webhook 503 দেয়, admin প্যানেলে বাংলায়
 *   জানানো হয়) — ম্যানুয়াল অ্যাডমিন-প্যানেল ফ্লো তবুও চলতে থাকে।
 * - শুধু TELEGRAM_ADMIN_CHAT_ID-এর চ্যাটই বট ব্যবহার করতে পারে; অন্য
 *   যেকেউ শুধু ভদ্র বাংলায় প্রত্যাখ্যান পায়, আর কিছুই না।
 *   ব্যতিক্রম: TELEGRAM_ADMIN_CHAT_ID env-এ বসানো না থাকলে, অ্যাডমিন
 *   প্যানেলের পেয়ারিং কোড দিয়ে `/start <কোড>` পাঠিয়ে চ্যাট লিংক করা
 *   যায় (live-chat.server.ts) — env-এ chat id থাকলে সেটাই অগ্রাধিকার পায়।
 * - লাইভ চ্যাট (v9.3): ভিজিটরের মেসেজ অ্যাডমিন চ্যাটে আসে; অ্যাডমিন ওই
 *   মেসেজে reply করলে বা `/reply <কোড> <উত্তর>` লিখলে উত্তরটি ভিজিটরের
 *   চ্যাটে যায়। `/chats` খোলা চ্যাট দেখায়, `/close <কোড>` বন্ধ করে।
 * - পেমেন্টের টাকা আসে MANUAL + Telegram যাচাই দিয়ে — এখানে কোনো
 *   পেমেন্ট-গেটওয়ে API নেই, কোনো টাকা লেনদেন হয় না।
 */
import { createAppDbAdminClient } from "@/lib/app-db.server";
import { reviewPaymentLog } from "@/lib/payment-verify.server";

const supabaseAdmin = createAppDbAdminClient();
import {
  closeLiveChatConversation,
  confirmAdminReplySent,
  findConversationByShortId,
  insertAdminLiveChatMessage,
  listOpenLiveChatConversations,
  resolveLiveChatAdminChatId,
  shortId,
  verifyPairingCodeAndLink,
} from "@/lib/live-chat.server";

export type TelegramBotConfig = {
  token: string;
  adminChatId: string;
  webhookSecret: string;
  configured: boolean;
  missing: string[];
};

/** Bot config comes ONLY from environment variables — never from app_config. */
export function getTelegramBotConfig(): TelegramBotConfig {
  const token = (process.env["TELEGRAM_BOT_TOKEN"] ?? "").trim();
  const adminChatId = (process.env["TELEGRAM_ADMIN_CHAT_ID"] ?? "").trim();
  const webhookSecret = (process.env["TELEGRAM_WEBHOOK_SECRET"] ?? "").trim();
  const missing: string[] = [];
  if (!token) missing.push("TELEGRAM_BOT_TOKEN");
  if (!adminChatId) missing.push("TELEGRAM_ADMIN_CHAT_ID");
  return { token, adminChatId, webhookSecret, configured: missing.length === 0, missing };
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

type InlineButton = { text: string; callback_data: string };

async function callTelegramApi(
  token: string,
  method: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; description?: string }> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
    } | null;
    if (res.ok && body?.ok) return { ok: true };
    console.error(`[telegram-bot] ${method} failed [${res.status}]: ${body?.description ?? "unknown"}`);
    return { ok: false, description: body?.description ?? `HTTP ${res.status}` };
  } catch (e) {
    console.error(`[telegram-bot] ${method} error`, e);
    return { ok: false, description: e instanceof Error ? e.message : "network error" };
  }
}

async function sendTelegramMessage(
  token: string,
  chatId: string,
  text: string,
  inlineKeyboard?: InlineButton[][],
): Promise<boolean> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (inlineKeyboard?.length) payload.reply_markup = { inline_keyboard: inlineKeyboard };
  return (await callTelegramApi(token, "sendMessage", payload)).ok;
}

async function answerCallbackQuery(
  token: string,
  callbackQueryId: string,
  text: string,
): Promise<void> {
  await callTelegramApi(token, "answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    text,
    show_alert: false,
  });
}

async function editMessageText(
  token: string,
  chatId: string,
  messageId: number,
  text: string,
): Promise<void> {
  await callTelegramApi(token, "editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });
}

// ─── (a) নতুন পেমেন্ট প্রুফ → অ্যাডমিন চ্যাট ────────────────────────────────

export type PaymentProofNotifyInput = {
  logId: string;
  orderId: string | null;
  userId: string | null;
  trxId: string;
  amount: number | null;
  paymentMethod: string | null;
  senderNumber: string | null;
};

/**
 * Called (fire-and-forget) from submitCustomerTrx() in payment-verify.server.ts
 * when a customer submits a TrxID that still needs a human (pending /
 * manual_review). Details are read back from the DB rows — never trusted
 * from the caller — and the message carries Approve / Reject buttons.
 */
export async function notifyPaymentProofTelegram(
  input: PaymentProofNotifyInput,
): Promise<{ sent: boolean }> {
  const cfg = getTelegramBotConfig();
  if (!cfg.configured) return { sent: false };

  const [{ data: order }, { data: profile }] = await Promise.all([
    input.orderId
      ? supabaseAdmin
          .from("orders")
          .select("id,product_name,package_label,price,payment_method,status,payment_status")
          .eq("id", input.orderId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    input.userId
      ? supabaseAdmin
          .from("profiles")
          .select("id,full_name,name,email,phone")
          .eq("id", input.userId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const customerName =
    profile?.full_name || profile?.name || profile?.email || input.userId || "অজানা গ্রাহক";
  const amount = input.amount ?? order?.price ?? null;
  const method = input.paymentMethod || order?.payment_method || "—";
  const product = order
    ? `${order.product_name}${order.package_label ? ` (${order.package_label})` : ""}`
    : "—";

  const lines = [
    "💰 <b>নতুন পেমেন্ট প্রুফ</b>",
    `<b>অর্ডার:</b> <code>${escapeHtml(input.orderId ?? "—")}</code>`,
    `<b>প্রোডাক্ট:</b> ${escapeHtml(product)}`,
    `<b>গ্রাহক:</b> ${escapeHtml(customerName)}${profile?.phone ? ` (${escapeHtml(profile.phone)})` : ""}`,
    `<b>পরিমাণ:</b> ${amount != null ? `৳${amount}` : "—"}`,
    `<b>TrxID:</b> <code>${escapeHtml(input.trxId)}</code>`,
    `<b>মাধ্যম:</b> ${escapeHtml(method)}`,
    input.senderNumber ? `<b>প্রেরকের নম্বর:</b> ${escapeHtml(input.senderNumber)}` : null,
  ].filter(Boolean);

  const sent = await sendTelegramMessage(cfg.token, cfg.adminChatId, lines.join("\n"), [
    [
      { text: "✅ Approve", callback_data: `pay:approve:${input.logId}` },
      { text: "❌ Reject", callback_data: `pay:reject:${input.logId}` },
    ],
  ]);
  return { sent };
}

// ─── (a2) কাস্টমার সাপোর্ট AI এসকালেশন → অ্যাডমিন Telegram বট ─────────────────

export type CustomerEscalationNotifyInput = {
  ticketId: string;
  userId: string | null;
  customerName: string | null;
  customerEmail: string | null;
  whatsappNumber: string;
  telegramUsername: string | null;
  issueSummary: string;
  conversationTranscript: string;
};

/**
 * Automatically forwards an unresolved customer support issue from the
 * SMFTA SHOP Customer Support AI to the Admin Telegram Bot with the customer's
 * issue, user ID, conversation details, WhatsApp number, and optional Telegram username.
 */
export async function notifyCustomerEscalationTelegram(
  input: CustomerEscalationNotifyInput,
): Promise<{ sent: boolean; reason?: string }> {
  const cfg = getTelegramBotConfig();
  const targetChatId = cfg.adminChatId || (await resolveLiveChatAdminChatId()) || "";
  if (!cfg.token || !targetChatId) {
    return { sent: false, reason: "telegram_not_configured" };
  }

  const cleanTelegram = input.telegramUsername
    ? input.telegramUsername.startsWith("@")
      ? input.telegramUsername
      : `@${input.telegramUsername}`
    : "দেওয়া হয়নি";

  const lines = [
    "🚨 <b>কাস্টমার সাপোর্ট এসকালেশন — SMFTA SHOP</b>",
    `<b>টিকিট আইডি:</b> <code>${escapeHtml(input.ticketId)}</code>`,
    `<b>ইউজার আইডি:</b> <code>${escapeHtml(input.userId || "Guest Visitor")}</code>`,
    input.customerName || input.customerEmail
      ? `<b>গ্রাহক:</b> ${escapeHtml(input.customerName || "—")}${
          input.customerEmail ? ` (${escapeHtml(input.customerEmail)})` : ""
        }`
      : null,
    `<b>WhatsApp নম্বর:</b> <code>${escapeHtml(input.whatsappNumber)}</code>`,
    `<b>Telegram ইউজারনেম:</b> ${escapeHtml(cleanTelegram)}`,
    "",
    `<b>সমস্যার বিবরণ:</b>\n${escapeHtml(input.issueSummary.slice(0, 800))}`,
    "",
    `<b>কথোপকথনের বিবরণ (AI Conversation):</b>\n${escapeHtml(
      input.conversationTranscript.slice(0, 1800) || "—",
    )}`,
  ].filter(Boolean);

  const sent = await sendTelegramMessage(cfg.token, targetChatId, lines.join("\n"));
  return { sent };
}

// ─── (b) নম্বর দিয়ে গ্রাহক খোঁজা ───────────────────────────────────────────

/** 017…, +88017…, 88017… — সব ফরম্যাট একই নম্বর হিসেবে মেলানো হয়। */
function phoneCandidates(raw: string): string[] {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return [];
  const out = new Set<string>([digits]);
  if (digits.startsWith("880") && digits.length >= 12) {
    out.add(`0${digits.slice(3)}`);
  } else if (digits.startsWith("0") && digits.length >= 11) {
    out.add(`880${digits.slice(1)}`);
  } else if (digits.length === 10 && digits.startsWith("1")) {
    out.add(`0${digits}`);
    out.add(`880${digits}`);
  }
  return [...out];
}

function fmtDate(value: string | null): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return value;
  }
}

async function lookupByPhone(phoneRaw: string): Promise<string> {
  const candidates = phoneCandidates(phoneRaw);
  if (!candidates.length) return "সঠিক একটি মোবাইল নম্বর দিন। যেমন: <code>/user 017XXXXXXXX</code>";

  const { data: profiles } = await supabaseAdmin
    .from("profiles")
    .select("id,full_name,name,email,phone,balance,created_at")
    .in("phone", candidates)
    .limit(5);
  const rows = (profiles ?? []) as Array<{
    id: string;
    full_name: string | null;
    name: string | null;
    email: string | null;
    phone: string | null;
    balance: number;
    created_at: string;
  }>;

  // No profile under this number — maybe the payer only exists in payment logs.
  if (!rows.length) {
    const { data: logs } = await supabaseAdmin
      .from("payment_verification_logs")
      .select("id,customer_submitted_trx_id,amount,payment_method,status,created_at")
      .in("sender_number", candidates)
      .order("created_at", { ascending: false })
      .limit(5);
    if (!logs?.length) {
      return `এই নম্বরে কোনো গ্রাহক পাওয়া যায়নি: <code>${escapeHtml(phoneRaw)}</code>`;
    }
    const lines = [
      `⚠️ প্রোফাইল পাওয়া যায়নি, তবে এই নম্বরে পেমেন্ট লগ আছে: <code>${escapeHtml(phoneRaw)}</code>`,
      "",
      "<b>পেমেন্ট:</b>",
      ...(logs as Array<Record<string, unknown>>).map(
        (l) =>
          `• ${escapeHtml(String(l.customer_submitted_trx_id ?? "—"))} — ৳${l.amount ?? "—"} — ${escapeHtml(String(l.payment_method ?? "—"))} — ${escapeHtml(String(l.status ?? "—"))} (${fmtDate(String(l.created_at ?? ""))})`,
      ),
    ];
    return lines.join("\n");
  }

  const sections: string[] = [];
  for (const p of rows) {
    const name = p.full_name || p.name || p.email || "নাম নেই";
    const [orders, logs] = await Promise.all([
      supabaseAdmin
        .from("orders")
        .select("id,product_name,package_label,price,payment_method,status,payment_status,created_at")
        .eq("user_id", p.id)
        .order("created_at", { ascending: false })
        .limit(5),
      supabaseAdmin
        .from("payment_verification_logs")
        .select("customer_submitted_trx_id,amount,payment_method,status,created_at")
        .eq("user_id", p.id)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);
    const orderLines = ((orders.data ?? []) as Array<Record<string, unknown>>).map(
      (o) =>
        `• ${escapeHtml(String(o.product_name ?? "—"))}${o.package_label ? ` (${escapeHtml(String(o.package_label))})` : ""} — ৳${o.price ?? "—"} — ${escapeHtml(String(o.status ?? "—"))}/${escapeHtml(String(o.payment_status ?? "—"))} (${fmtDate(String(o.created_at ?? ""))})`,
    );
    const payLines = ((logs.data ?? []) as Array<Record<string, unknown>>).map(
      (l) =>
        `• ${escapeHtml(String(l.customer_submitted_trx_id ?? "—"))} — ৳${l.amount ?? "—"} — ${escapeHtml(String(l.payment_method ?? "—"))} — ${escapeHtml(String(l.status ?? "—"))} (${fmtDate(String(l.created_at ?? ""))})`,
    );
    sections.push(
      [
        `👤 <b>${escapeHtml(name)}</b>`,
        `<b>নম্বর:</b> ${escapeHtml(p.phone ?? phoneRaw)}`,
        p.email ? `<b>ইমেইল:</b> ${escapeHtml(p.email)}` : null,
        `<b>ওয়ালেট ব্যালেন্স:</b> ৳${p.balance ?? 0}`,
        `<b>গ্রাহক হয়েছেন:</b> ${fmtDate(p.created_at)}`,
        "",
        `<b>অর্ডার (${(orders.data ?? []).length}):</b>`,
        orderLines.length ? orderLines.join("\n") : "কোনো অর্ডার নেই।",
        "",
        `<b>পেমেন্ট (${(logs.data ?? []).length}):</b>`,
        payLines.length ? payLines.join("\n") : "কোনো পেমেন্ট লগ নেই।",
      ]
        .filter((x) => x !== null)
        .join("\n"),
    );
  }
  return sections.join("\n\n─────────\n\n");
}

// ─── (c)+(d) আপডেট হ্যান্ডলার: অ্যাক্সেস কন্ট্রোল + কমান্ড + বোতাম ───────────

const HELP_TEXT = [
  "👋 <b>SMFTA SHOP অ্যাডমিন বট</b>",
  "",
  "কমান্ড:",
  "• <code>/user 017XXXXXXXX</code> — নম্বর দিয়ে গ্রাহক খুঁজুন",
  "• <code>#017XXXXXXXX</code> — একই কাজ, শুধু # দিয়ে",
  "• <code>/start</code> — এই সাহায্য বার্তা",
  "",
  "<b>লাইভ চ্যাট (ওয়েবসাইট ভিজিটর):</b>",
  "• ভিজিটরের মেসেজে <b>reply</b> করে উত্তর দিন, অথবা লিখুন: <code>/reply &lt;কোড&gt; &lt;উত্তর&gt;</code>",
  "• <code>/chats</code> — খোলা লাইভ চ্যাটগুলো দেখুন",
  "• <code>/close &lt;কোড&gt;</code> — একটি চ্যাট বন্ধ করুন",
  "",
  "নতুন পেমেন্ট প্রুফ এলে এখানেই Approve / Reject বোতামসহ নোটিফিকেশন আসবে।",
].join("\n");

const REFUSAL = (chatId: string | number) =>
  [
    "দুঃখিত, এই বটটি শুধুমাত্র SMFTA SHOP অ্যাডমিনের জন্য। 🙏",
    "আপনার কোনো অনুরোধ গ্রহণ করা হয়নি। সাহায্যের জন্য দোকানের সাপোর্ট পেজে যোগাযোগ করুন।",
    "",
    `আপনার চ্যাট আইডি: <code>${escapeHtml(chatId)}</code> (অ্যাডমিন হলে এটা TELEGRAM_ADMIN_CHAT_ID-এ বসান)`,
  ].join("\n");

const UUID_RE = /^[0-9a-f-]{36}$/i;

type TelegramUpdate = {
  message?: {
    message_id: number;
    chat?: { id: string | number };
    from?: { id: string | number };
    text?: string;
    reply_to_message?: { text?: string };
  };
  callback_query?: {
    id: string;
    from?: { id: string | number };
    message?: { message_id: number; chat?: { id: string | number }; text?: string };
    data?: string;
  };
};

/**
 * Handle one Telegram update. Always safe to call: unknown chats get only the
 * Bangla refusal, and any internal failure is logged, never leaked to Telegram.
 */
export async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  const cfg = getTelegramBotConfig();
  if (!cfg.token) {
    console.error("[telegram-bot] bot is disabled — missing env:", cfg.missing.join(", "));
    return;
  }

  // Effective admin chat: env TELEGRAM_ADMIN_CHAT_ID wins; otherwise the
  // chat linked by pairing (/start <code>). While nothing is linked, only
  // pairing is processed — no admin powers are granted to anyone.
  const adminChatId = await resolveLiveChatAdminChatId();

  // ── Inline Approve / Reject buttons ──
  const cq = update.callback_query;
  if (cq) {
    const senderId = String(cq.from?.id ?? "");
    if (!adminChatId || senderId !== adminChatId) {
      await answerCallbackQuery(cfg.token, cq.id, "দুঃখিত, এই বটটি শুধুমাত্র অ্যাডমিনের জন্য।");
      return;
    }
    const match = /^pay:(approve|reject):([0-9a-f-]+)$/i.exec(String(cq.data ?? "").trim());
    if (!match) {
      await answerCallbackQuery(cfg.token, cq.id, "অচেনা বোতাম।");
      return;
    }
    const decision = match[1] === "approve" ? "verify" : "reject";
    const logId = match[2]!;
    if (!UUID_RE.test(logId)) {
      await answerCallbackQuery(cfg.token, cq.id, "ভুল লগ আইডি।");
      return;
    }
    // SAME status update as the admin panel — shared reviewPaymentLog().
    // It throws when the log is missing/already reviewed; answer with the
    // real message either way so the admin always gets feedback.
    let result: Awaited<ReturnType<typeof reviewPaymentLog>>;
    try {
      result = await reviewPaymentLog({ logId, decision });
    } catch (e) {
      await answerCallbackQuery(
        cfg.token,
        cq.id,
        e instanceof Error ? e.message : "পর্যালোচনা করা যায়নি।",
      );
      return;
    }
    await answerCallbackQuery(cfg.token, cq.id, result.message);
    // Mark the original notification so a second tap cannot re-apply it.
    if (cq.message?.message_id && cq.message?.chat?.id != null) {
      const stamp =
        result.status === "verified"
          ? "\n\n✅ <b>যাচাই সম্পন্ন — অ্যাডমিন Telegram থেকে Approve করেছেন।</b>"
          : result.status === "failed"
            ? "\n\n❌ <b>প্রত্যাখ্যান করা হয়েছে — অ্যাডমিন Telegram থেকে Reject করেছেন।</b>"
            : `\n\nℹ️ ${escapeHtml(result.message)}`;
      await editMessageText(
        cfg.token,
        String(cq.message.chat.id),
        cq.message.message_id,
        `${cq.message.text ?? ""}${stamp}`,
      );
    } else {
      await sendTelegramMessage(cfg.token, adminChatId, result.message);
    }
    return;
  }

  // ── Text messages ──
  const msg = update.message;
  if (!msg || typeof msg.text !== "string") return;
  const chatId = String(msg.chat?.id ?? msg.from?.id ?? "");
  if (!chatId) return;
  const text = msg.text.trim();

  // ── Pairing: /start <code> — runs BEFORE the admin check, because the
  //    whole point is linking the admin chat when none is configured yet.
  const startCode = /^\/start\s+([A-Za-z0-9-]{4,16})\s*$/i.exec(text);
  if (startCode) {
    const code = startCode[1]!;
    if (adminChatId && chatId !== adminChatId) {
      await sendTelegramMessage(cfg.token, chatId, REFUSAL(chatId));
      return;
    }
    const result = await verifyPairingCodeAndLink(code, chatId);
    if (result.linked) {
      await sendTelegramMessage(
        cfg.token,
        chatId,
        "✅ <b>লাইভ চ্যাট যুক্ত হয়েছে!</b>\n\nএই চ্যাট এখন SMFTA SHOP-এর অ্যাডমিন চ্যাট। ওয়েবসাইটের ভিজিটর মানুষের সাথে কথা বললে (লাইভ চ্যাট) তাদের মেসেজ এখানে আসবে — মেসেজে reply করে উত্তর দিন।\n\nআরও জানতে /help লিখুন।",
      );
    } else {
      const reason =
        result.reason === "code_expired"
          ? "কোডটির মেয়াদ শেষ হয়ে গেছে। অ্যাডমিন প্যানেল থেকে নতুন কোড নিন।"
          : result.reason === "code_used"
            ? "কোডটি ইতিমধ্যে ব্যবহার করা হয়েছে। অ্যাডমিন প্যানেল থেকে নতুন কোড নিন।"
            : "কোডটি মেলেনি। অ্যাডমিন প্যানেল (Telegram → লাইভ চ্যাট) থেকে নতুন কোড নিয়ে আবার চেষ্টা করুন।";
      await sendTelegramMessage(cfg.token, chatId, `❌ পেয়ারিং হয়নি — ${reason}`);
    }
    return;
  }

  // No admin linked yet: explain how to link, reveal nothing else.
  if (!adminChatId) {
    await sendTelegramMessage(
      cfg.token,
      chatId,
      [
        "👋 <b>SMFTA SHOP অ্যাডমিন বট</b>",
        "",
        "এই বটটি এখনো কোনো অ্যাডমিন চ্যাটের সাথে যুক্ত নয়। যুক্ত করতে অ্যাডমিন প্যানেলে যান (Telegram → লাইভ চ্যাট), পেয়ারিং কোড তৈরি করুন, তারপর এখানে লিখুন:",
        "<code>/start &lt;কোড&gt;</code>",
        "",
        `আপনার চ্যাট আইডি: <code>${escapeHtml(chatId)}</code>`,
      ].join("\n"),
    );
    return;
  }

  if (chatId !== adminChatId) {
    await sendTelegramMessage(cfg.token, chatId, REFUSAL(chatId));
    return;
  }

  if (text === "/start" || text === "/help") {
    await sendTelegramMessage(cfg.token, chatId, HELP_TEXT);
    return;
  }

  // ── Live chat: reply-to / /reply / /chats / /close (v9.3) ──
  if (await handleLiveChatAdminText(cfg.token, adminChatId, text, msg.reply_to_message?.text)) return;

  // "/user 017XXXXXXXX" — admin number search.
  const userCmd = /^\/user\s+(.+)$/i.exec(text);
  if (userCmd) {
    const reply = await lookupByPhone(userCmd[1]!.trim());
    await sendTelegramMessage(cfg.token, chatId, reply);
    return;
  }

  // "#017XXXXXXXX" — same search with a # prefix.
  const hashCmd = /^#(.+)$/.exec(text);
  if (hashCmd) {
    const reply = await lookupByPhone(hashCmd[1]!.trim());
    await sendTelegramMessage(cfg.token, chatId, reply);
    return;
  }

  // A bare phone number on its own is also treated as a lookup (admin-only).
  if (/^[+0-9][0-9\s-]{9,16}$/.test(text)) {
    const reply = await lookupByPhone(text);
    await sendTelegramMessage(cfg.token, chatId, reply);
    return;
  }

  await sendTelegramMessage(
    cfg.token,
    chatId,
    "বুঝতে পারিনি। গ্রাহক খুঁজতে লিখুন: <code>/user 017XXXXXXXX</code> অথবা <code>#017XXXXXXXX</code>। লাইভ চ্যাটের উত্তর দিতে ভিজিটরের মেসেজে reply করুন, অথবা <code>/reply &lt;কোড&gt; &lt;উত্তর&gt;</code> লিখুন।",
  );
}

/**
 * Live-chat admin commands (v9.3). Returns true when the text was a
 * live-chat command/reply and has been handled (so the caller must not
 * fall through to the phone lookup / generic fallback).
 *
 * - Reply (quote) to a forwarded visitor message → that conversation.
 * - `/reply <8-char code> <text>` → that conversation.
 * - `/chats` → list open conversations with their codes.
 * - `/close <8-char code>` → close that conversation.
 * A command typed as a reply to a visitor message is NOT stored as a
 * reply — commands always win over the quoted context.
 */
async function handleLiveChatAdminText(
  token: string,
  adminChatId: string,
  text: string,
  repliedText: string | undefined,
): Promise<boolean> {
  const quoted = /লাইভ চ্যাট #([0-9a-f]{8})/i.exec(repliedText ?? "");
  const replyCmd = /^\/reply\s+([0-9a-f]{8})\s+([\s\S]+)$/i.exec(text);
  const short = replyCmd?.[1] ?? (quoted && !text.startsWith("/") ? quoted[1] : undefined);
  if (short) {
    const answer = (replyCmd ? replyCmd[2]! : text).trim();
    if (!answer) {
      await sendTelegramMessage(token, adminChatId, "উত্তরটি খালি — কিছু লিখে আবার চেষ্টা করুন।");
      return true;
    }
    const conv = await findConversationByShortId(short);
    if (!conv) {
      await sendTelegramMessage(
        token,
        adminChatId,
        `ওই কোডের (#${short}) কোনো খোলা লাইভ চ্যাট পাওয়া যায়নি — হয়তো বন্ধ হয়ে গেছে। <code>/chats</code> দিয়ে খোলা চ্যাটগুলো দেখুন।`,
      );
      return true;
    }
    const saved = await insertAdminLiveChatMessage(conv.id, answer);
    if (saved) await confirmAdminReplySent(short);
    else {
      await sendTelegramMessage(
        token,
        adminChatId,
        `❌ উত্তরটি সংরক্ষণ করা যায়নি (#${short}) — আবার চেষ্টা করুন।`,
      );
    }
    return true;
  }

  if (text === "/chats") {
    const open = await listOpenLiveChatConversations(10);
    if (!open.length) {
      await sendTelegramMessage(token, adminChatId, "💬 এখন কোনো খোলা লাইভ চ্যাট নেই।");
      return true;
    }
    const lines = ["💬 <b>খোলা লাইভ চ্যাট</b>", ""];
    for (const { conversation, lastMessage } of open) {
      const when = fmtDate(conversation.updated_at);
      lines.push(
        `• <code>#${shortId(conversation.id)}</code> — ${escapeHtml((lastMessage ?? "—").slice(0, 80))} (${when})`,
      );
    }
    lines.push("", "উত্তর দিতে লিখুন: <code>/reply &lt;কোড&gt; &lt;উত্তর&gt;</code>");
    await sendTelegramMessage(token, adminChatId, lines.join("\n"));
    return true;
  }

  const closeCmd = /^\/close(?:\s+([0-9a-f]{8}))?\s*$/i.exec(text);
  if (closeCmd) {
    const code = closeCmd[1];
    if (!code) {
      await sendTelegramMessage(token, adminChatId, "ব্যবহার: <code>/close &lt;কোড&gt;</code> — কোডটি <code>/chats</code>-এ দেখুন।");
      return true;
    }
    const conv = await findConversationByShortId(code);
    if (!conv) {
      await sendTelegramMessage(token, adminChatId, `ওই কোডের (#${code}) কোনো খোলা লাইভ চ্যাট পাওয়া যায়নি।`);
      return true;
    }
    await closeLiveChatConversation(conv.id);
    await sendTelegramMessage(token, adminChatId, `✅ লাইভ চ্যাট #${code} বন্ধ করা হয়েছে।`);
    return true;
  }

  return false;
}
