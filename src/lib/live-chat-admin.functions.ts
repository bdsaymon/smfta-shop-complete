import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdminAuth } from "@/lib/app-auth-middleware";

export const getLiveChatAdminStatus = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async () => {
    const hasToken = Boolean((process.env["TELEGRAM_BOT_TOKEN"] ?? "").trim());
    const hasEnvAdminChatId = Boolean((process.env["TELEGRAM_ADMIN_CHAT_ID"] ?? "").trim());
    return {
      hasToken,
      hasEnvAdminChatId,
      linkedViaPairing: false,
      linkedChatIdMasked: hasEnvAdminChatId ? "•••env" : null,
      configured: hasToken && hasEnvAdminChatId,
    };
  });

export const createLiveChatPairingCode = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => z.object({}).parse(d))
  .handler(async () => {
    throw new Error("Configure TELEGRAM_BOT_TOKEN in server environment to enable Telegram pairing.");
  });
