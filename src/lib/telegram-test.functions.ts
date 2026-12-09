import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";

function unwrap(v: unknown): unknown {
  if (v && typeof v === "object" && "value" in (v as Record<string, unknown>))
    return (v as Record<string, unknown>).value;
  return v;
}

/**
 * Sends a real test message to the admin chat using the bot token saved in
 * app_config (or server env). Reports the real Telegram API outcome.
 */
export const sendTelegramTestMessage = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => z.object({}).parse(d ?? {}))
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const rows = getTableRows("app_config").filter((r) =>
      ["telegram_bot_token", "telegram_admin_chat_id"].includes(String(r.key)),
    );
    const cfg: Record<string, unknown> = {};
    for (const r of rows) cfg[String(r.key)] = unwrap(r.value);

    const token = String(cfg.telegram_bot_token ?? process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
    const chatId = String(cfg.telegram_admin_chat_id ?? process.env.TELEGRAM_ADMIN_CHAT_ID ?? "").trim();
    if (!token) return { sent: false, error: "No bot token saved — set the bot token first." };
    if (!chatId)
      return { sent: false, error: "No admin chat ID saved — set the admin chat ID first." };

    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: "✅ SMFTA SHOP test message — Telegram bot is working.",
          disable_web_page_preview: true,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        description?: string;
      } | null;
      if (res.ok && body?.ok) return { sent: true };
      return {
        sent: false,
        error: `Telegram rejected the message (${res.status}): ${body?.description ?? "unknown error"}`,
      };
    } catch (e) {
      return {
        sent: false,
        error: e instanceof Error ? e.message : "Could not reach Telegram.",
      };
    }
  });
