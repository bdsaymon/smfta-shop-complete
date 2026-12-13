// Telegram webhook — receives updates from api.telegram.org for the admin bot.
//
//   POST /api/telegram-webhook   ← set this URL in BotFather's setWebhook call
//   GET  /api/telegram-webhook   ← tiny health check (no secrets in the reply)
//
// Security, following the cleanup-uploads.ts pattern:
// - If TELEGRAM_WEBHOOK_SECRET is set, Telegram must send it back as the
//   `X-Telegram-Bot-Api-Secret-Token` header (set via setWebhook's secret_token
//   param); a wrong/missing token is rejected with 403.
// - If the secret is NOT set, there is no header to check — the handler then
//   relies only on the bot's own access control (only TELEGRAM_ADMIN_CHAT_ID
//   gets a real reply; anyone else gets a Bangla refusal and nothing else).
//   Limitation: without the secret, anyone who guesses this URL can POST fake
//   updates — but they still cannot *do* anything, because every command and
//   every Approve/Reject tap is re-checked against the admin chat id, and the
//   bot token itself is never exposed. Set the secret in Vercel env anyway.
// - If TELEGRAM_BOT_TOKEN / TELEGRAM_ADMIN_CHAT_ID is missing, the bot is
//   disabled: POST returns 503 with a clear Bangla message, and the manual
//   admin-panel flow keeps working untouched. (v9.3: only the TOKEN gates
//   the webhook now — with a token but no admin chat id yet, the webhook
//   still runs in pairing mode so `/start <code>` from Admin → Telegram
//   → Live Chat can link the admin chat. handleTelegramUpdate grants no
//   admin powers until a chat is linked.)
// - Always answer 200 after handling, so Telegram does not retry the update.
import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { getTelegramBotConfig, handleTelegramUpdate } from "@/lib/telegram-bot.server";
import { ensureEncryptedTelegramWebhookSecret } from "@/lib/telegram-config.server";

function secretMatches(provided: string | null, expected: string): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export const Route = createFileRoute("/api/telegram-webhook")({
  server: {
    handlers: {
      GET: async () => {
        const initial = getTelegramBotConfig();
        if (initial.token && !initial.webhookSecret) {
          ensureEncryptedTelegramWebhookSecret();
        }
        const cfg = getTelegramBotConfig();
        const hasWebhookSecret = Boolean(cfg.webhookSecret);
        return Response.json({
          ok: cfg.configured && hasWebhookSecret,
          configured: cfg.configured,
          webhookSecretConfigured: hasWebhookSecret,
          missing: cfg.missing,
          message: cfg.configured
            ? hasWebhookSecret
              ? "Telegram bot and webhook secret are configured. Register setWebhook with X-Telegram-Bot-Api-Secret-Token enabled."
              : "Telegram bot is configured, but TELEGRAM_WEBHOOK_SECRET is required before accepting webhook updates."
            : "Telegram bot is disabled — configure TELEGRAM_BOT_TOKEN and TELEGRAM_ADMIN_CHAT_ID in server environment or Admin → Telegram Encrypted Credentials.",
        });
      },
      POST: async ({ request }) => {
        const cfg = getTelegramBotConfig();
        if (!cfg.token) {
          return Response.json(
            {
              ok: false,
              error: "telegram_bot_disabled",
              message:
                "টেলিগ্রাম বট বন্ধ আছে — সার্ভার এনভায়রনমেন্ট অথবা Admin → Telegram থেকে TELEGRAM_BOT_TOKEN সেট করুন। ম্যানুয়াল অ্যাডমিন-প্যানেল ফ্লো তবুও চলবে।",
              missing: cfg.missing,
            },
            { status: 503 },
          );
        }

        // Fail-closed shared-secret verification: every webhook POST MUST carry a valid
        // X-Telegram-Bot-Api-Secret-Token matching TELEGRAM_WEBHOOK_SECRET (env or encrypted vault).
        const expectedSecret = cfg.webhookSecret || ensureEncryptedTelegramWebhookSecret();
        if (!expectedSecret) {
          return Response.json(
            {
              ok: false,
              error: "telegram_webhook_secret_required",
              message: "TELEGRAM_WEBHOOK_SECRET is not configured on the server.",
            },
            { status: 503 },
          );
        }
        const provided = request.headers.get("x-telegram-bot-api-secret-token");
        if (!secretMatches(provided, expectedSecret)) {
          return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        }

        let update: unknown;
        try {
          update = await request.json();
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
        }

        try {
          await handleTelegramUpdate(update as Parameters<typeof handleTelegramUpdate>[0]);
        } catch (e) {
          // Never leak internals to Telegram, and never 500 (Telegram retries).
          console.error("[telegram-webhook] handler error", e);
        }
        return Response.json({ ok: true });
      },
    },
  },
});
