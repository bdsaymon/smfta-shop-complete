import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Admin-only Live Chat ↔ Telegram pairing (v9.3).
 *
 * The bot token is NEVER handled here — it lives only in the Vercel env
 * (TELEGRAM_BOT_TOKEN) and is never returned to the browser. These
 * functions only (a) report whether a live-chat admin is linked and
 * (b) mint a one-time pairing code the admin types into the bot as
 * `/start <code>`. The plain code is shown once in the admin UI; the
 * DB stores only its sha256 hash (see live-chat.server.ts).
 */

async function assertAdmin(userId: string, email?: string | null): Promise<void> {
  const { isApprovedAdminEmail } = await import("@/lib/admin-session.server");
  if (isApprovedAdminEmail(email)) return;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [{ data: access }, { data: role }] = await Promise.all([
    supabaseAdmin.from("admin_access").select("user_id").eq("user_id", userId).maybeSingle(),
    supabaseAdmin.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle(),
  ]);
  if (!access && !role) throw new Error("Forbidden: approved admin only");
}

function maskChatId(chatId: string | null): string | null {
  if (!chatId) return null;
  return chatId.length > 4 ? `•••${chatId.slice(-4)}` : "•••";
}

export const getLiveChatAdminStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId, context.email);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getLiveChatBotToken, resolveLiveChatAdminChatId } = await import(
      "@/lib/live-chat.server"
    );
    const hasToken = Boolean(getLiveChatBotToken());
    const hasEnvAdminChatId = Boolean((process.env["TELEGRAM_ADMIN_CHAT_ID"] ?? "").trim());
    const linkedChatId = await resolveLiveChatAdminChatId();
    return {
      hasToken,
      hasEnvAdminChatId,
      linkedViaPairing: !hasEnvAdminChatId && linkedChatId !== null,
      linkedChatIdMasked: maskChatId(linkedChatId),
      configured: hasToken && linkedChatId !== null,
    };
  });

export const createLiveChatPairingCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({}).parse(d))
  .handler(async ({ context }) => {
    await assertAdmin(context.userId, context.email);
    const { createLiveChatPairingCode } = await import("@/lib/live-chat.server");
    // The plain code is returned only in this response — it is shown
    // once in the admin UI and never stored. Valid 15 minutes, one use.
    return createLiveChatPairingCode(context.userId);
  });
