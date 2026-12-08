import { createServerFn } from "@tanstack/react-start";
import { requireAppAdminAuth } from "@/lib/app-auth-middleware";

export const getTelegramBotStatus = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async () => {
    const hasToken = Boolean((process.env["TELEGRAM_BOT_TOKEN"] ?? "").trim());
    const hasEnvAdminChatId = Boolean((process.env["TELEGRAM_ADMIN_CHAT_ID"] ?? "").trim());
    const hasSecret = Boolean((process.env["TELEGRAM_WEBHOOK_SECRET"] ?? "").trim());
    return {
      hasToken,
      hasAdminChatId: hasEnvAdminChatId,
      hasSecret,
      configured: hasToken && hasEnvAdminChatId,
      linkedViaPairing: false,
    };
  });
