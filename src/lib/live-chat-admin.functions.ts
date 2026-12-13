import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";

export const getLiveChatAdminStatus = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getResolvedTelegramConfig, maskChatIdValue } = await import(
      "@/lib/telegram-config.server"
    );
    const { resolveLiveChatAdminChatId } = await import("@/lib/live-chat.server");
    const cfg = getResolvedTelegramConfig();
    const linked = await resolveLiveChatAdminChatId();
    const hasToken = Boolean(cfg.token);
    const hasConfiguredChatId = Boolean(cfg.adminChatId);
    const linkedViaPairing = !hasConfiguredChatId && Boolean(linked);
    const effectiveChatId = cfg.adminChatId || linked || "";
    return {
      hasToken,
      hasEnvAdminChatId: hasConfiguredChatId,
      linkedViaPairing,
      linkedChatIdMasked: effectiveChatId ? maskChatIdValue(effectiveChatId) : null,
      configured: hasToken && Boolean(effectiveChatId),
    };
  });

export const createLiveChatPairingCode = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => z.object({}).parse(d ?? {}))
  .handler(async () => {
    const { getResolvedTelegramConfig } = await import("@/lib/telegram-config.server");
    const cfg = getResolvedTelegramConfig();
    if (!cfg.token) {
      throw new Error(
        "Configure TELEGRAM_BOT_TOKEN in server environment or Admin → Telegram Encrypted Credentials first.",
      );
    }
    const { createPairingCode } = await import("@/lib/live-chat.server");
    return createPairingCode();
  });
