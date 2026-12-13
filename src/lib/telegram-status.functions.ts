import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";

const saveCredentialsSchema = z.object({
  botToken: z.string().max(256).optional(),
  adminChatId: z.string().max(40).optional(),
  webhookSecret: z.string().max(256).optional(),
  clearBotToken: z.boolean().optional(),
  clearAdminChatId: z.boolean().optional(),
  clearWebhookSecret: z.boolean().optional(),
});

/**
 * Returns safe Telegram bot status (booleans, source tags, masked fingerprints,
 * and exact missing credential names). Raw secrets are NEVER returned to clients.
 */
export const getTelegramBotStatus = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getSafeTelegramStatus } = await import("@/lib/telegram-config.server");
    const { resolveLiveChatAdminChatId } = await import("@/lib/live-chat.server");
    const linkedChat = await resolveLiveChatAdminChatId();
    const base = getSafeTelegramStatus(false);
    const linkedViaPairing = !base.hasAdminChatId && Boolean(linkedChat);
    return getSafeTelegramStatus(linkedViaPairing);
  });

/**
 * Secure write-only admin endpoint to store or rotate Telegram Bot credentials
 * encrypted with AES-256-GCM on the server.
 */
export const saveTelegramCredentials = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => saveCredentialsSchema.parse(d ?? {}))
  .handler(async ({ data }) => {
    const { saveEncryptedTelegramConfig } = await import("@/lib/telegram-config.server");
    return saveEncryptedTelegramConfig(data);
  });
