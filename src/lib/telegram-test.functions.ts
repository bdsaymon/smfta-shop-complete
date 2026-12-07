import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

function unwrap(v: unknown): unknown {
  if (v && typeof v === "object" && "value" in (v as Record<string, unknown>))
    return (v as Record<string, unknown>).value;
  return v;
}

/**
 * Sends a short test message to the admin chat using the bot token saved in
 * app_config (admin → Telegram). Returns the real outcome — never claims
 * success when Telegram rejected the call or the token/chat id is missing.
 */
export const sendTelegramTestMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({}).parse(d))
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("app_config")
      .select("key,value")
      .in("key", ["telegram_bot_token", "telegram_admin_chat_id"]);
    const cfg: Record<string, unknown> = {};
    for (const r of rows ?? [])
      cfg[(r as { key: string }).key] = unwrap((r as { value: unknown }).value);

    const token = String(cfg.telegram_bot_token ?? "").trim();
    const chatId = String(cfg.telegram_admin_chat_id ?? "").trim();
    if (!token) return { sent: false, error: "No bot token saved — set the bot token first." };
    if (!chatId)
      return { sent: false, error: "No admin chat ID saved — set the admin chat ID first." };

    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: "✅ MSFTA SHOP test message — Telegram bot is working.",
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
