import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attachAppAuth, requireAppAuth } from "@/lib/app-auth-middleware";

const schema = z.object({
  orderId: z.string().min(1),
});

function unwrap(v: unknown): unknown {
  if (v && typeof v === "object" && "value" in (v as Record<string, unknown>))
    return (v as Record<string, unknown>).value;
  return v;
}

/** Sends a Telegram notification for a new order using the bot configured in admin → Telegram. */
export const notifyOrderTelegram = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAuth])
  .validator((d: unknown) => schema.parse(d))
  .handler(async ({ data, context }) => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const order = getTableRows("orders").find(
      (o) => o.id === data.orderId && (context.isAdmin || o.user_id === context.userId),
    );
    if (!order) return { sent: 0, skipped: true as const };

    const configRows = getTableRows("app_config").filter((r) =>
      [
        "telegram_enabled",
        "telegram_bot_token",
        "telegram_channel_id",
        "telegram_admin_chat_id",
        "telegram_order_notifications",
      ].includes(String(r.key)),
    );
    const cfg: Record<string, unknown> = {};
    for (const r of configRows) cfg[String(r.key)] = unwrap(r.value);

    const { getResolvedTelegramConfig } = await import("@/lib/telegram-config.server");
    const tgCfg = getResolvedTelegramConfig();

    const enabled = String(cfg.telegram_enabled ?? "") !== "false" && !!cfg.telegram_enabled;
    const orderNotifications = cfg.telegram_order_notifications;
    const orderNotifyOff = orderNotifications === false || orderNotifications === "false";
    const token = tgCfg.token;
    const targets = [tgCfg.adminChatId, cfg.telegram_channel_id]
      .map((v) => String(v ?? "").trim())
      .filter(Boolean);

    if (!enabled || orderNotifyOff || !token || targets.length === 0) {
      return { sent: 0, skipped: true as const };
    }

    const lines = [
      "🛒 <b>New SMFTA SHOP order received</b>",
      `<b>Product:</b> ${order.product_name ?? ""}`,
      `<b>Package:</b> ${order.package_label ?? ""}`,
      `<b>Amount:</b> ৳${order.price ?? 0}`,
      `<b>Payment:</b> ${order.payment_method ?? ""}`,
      order.account_link ? `<b>Account:</b> ${order.account_link}` : null,
      `<b>Order ID:</b> <code>${order.id}</code>`,
      `<b>Customer:</b> ${String(context.email ?? context.userId)}`,
      `<b>Time:</b> ${order.created_at ?? new Date().toISOString()}`,
    ].filter(Boolean);

    let sent = 0;
    for (const chatId of targets) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: lines.join("\n"),
            parse_mode: "HTML",
            disable_web_page_preview: true,
          }),
        });
        const body = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
        if (res.ok && body?.ok) sent += 1;
        else console.error(`[telegram] send failed [${res.status}]: ${body?.description ?? "unknown"}`);
      } catch (e) {
        console.error("[telegram] send error", e);
      }
    }
    return { sent, skipped: false as const };
  });
