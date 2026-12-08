import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Admin-only Telegram bot status for /admin/telegram.
 * Reports ONLY whether the env vars are present — the bot token itself is
 * never returned to the browser.
 */
export const getTelegramBotStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { isApprovedAdminEmail } = await import("@/lib/admin-session.server");
    if (!isApprovedAdminEmail(context.email)) {
      const [{ data: access }, { data: role }] = await Promise.all([
        supabaseAdmin.from("admin_access").select("user_id").eq("user_id", context.userId).maybeSingle(),
        supabaseAdmin.from("user_roles").select("role").eq("user_id", context.userId).eq("role", "admin").maybeSingle(),
      ]);
      if (!access && !role) throw new Error("Forbidden: approved admin only");
    }

    const hasToken = Boolean((process.env["TELEGRAM_BOT_TOKEN"] ?? "").trim());
    const hasEnvAdminChatId = Boolean((process.env["TELEGRAM_ADMIN_CHAT_ID"] ?? "").trim());
    const hasSecret = Boolean((process.env["TELEGRAM_WEBHOOK_SECRET"] ?? "").trim());
    // v9.3 — an admin chat linked by pairing code counts too (env wins
    // when set). The token itself is never returned to the browser.
    let linkedViaPairing = false;
    if (!hasEnvAdminChatId) {
      try {
        const { resolveLiveChatAdminChatId } = await import("@/lib/live-chat.server");
        linkedViaPairing = (await resolveLiveChatAdminChatId()) !== null;
      } catch {
        linkedViaPairing = false;
      }
    }
    const hasAdminChatId = hasEnvAdminChatId || linkedViaPairing;
    return {
      hasToken,
      hasAdminChatId,
      hasSecret,
      configured: hasToken && hasAdminChatId,
      linkedViaPairing,
    };
  });
