import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";

/**
 * Sends a real test message to the admin chat using the server-side resolved
 * Telegram credentials (process.env first, then AES-256-GCM encrypted app_config).
 */
export const sendTelegramTestMessage = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => z.object({}).parse(d ?? {}))
  .handler(async () => {
    const { getResolvedTelegramConfig } = await import("@/lib/telegram-config.server");
    const { resolveLiveChatAdminChatId } = await import("@/lib/live-chat.server");
    const cfg = getResolvedTelegramConfig();
    const token = cfg.token;
    const chatId = cfg.adminChatId || (await resolveLiveChatAdminChatId()) || "";

    if (!token) {
      return {
        sent: false,
        error: "Missing TELEGRAM_BOT_TOKEN — configure it in Server Env or the Encrypted Credentials panel first.",
      };
    }
    if (!chatId) {
      return {
        sent: false,
        error: "Missing TELEGRAM_ADMIN_CHAT_ID — configure your numeric Admin Chat ID first.",
      };
    }

    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: "✅ SMFTA SHOP test message — Telegram Admin Bot is connected and ready.",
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
