import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Only an order id is accepted; every notification detail is read back from the
// database row that belongs to the caller, so contents cannot be spoofed.
const schema = z.object({
  orderId: z.string().uuid(),
});

function unwrap(v: unknown): unknown {
  if (v && typeof v === "object" && "value" in (v as Record<string, unknown>))
    return (v as Record<string, unknown>).value;
  return v;
}

/** Sends a Telegram notification for a new order using the bot configured in admin → Telegram. */
export const notifyOrderTelegram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => schema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Trust only the order row owned by the authenticated caller.
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("id,product_name,package_label,price,payment_method,account_link,created_at,user_id")
      .eq("id", data.orderId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!order) return { sent: 0, skipped: true as const };

    const { data: rows } = await supabaseAdmin
      .from("app_config")
      .select("key,value")
      .in("key", [
        "telegram_enabled",
        "telegram_bot_token",
        "telegram_channel_id",
        "telegram_admin_chat_id",
        "telegram_order_notifications",
      ]);
    const cfg: Record<string, unknown> = {};
    for (const r of rows ?? []) cfg[(r as { key: string }).key] = unwrap((r as { value: unknown }).value);

    const enabled = String(cfg.telegram_enabled ?? "") !== "false" && !!cfg.telegram_enabled;
    const orderNotifications = cfg.telegram_order_notifications;
    const orderNotifyOff = orderNotifications === false || orderNotifications === "false";
    const token = String(cfg.telegram_bot_token ?? "").trim();
    const targets = [cfg.telegram_admin_chat_id, cfg.telegram_channel_id]
      .map((v) => String(v ?? "").trim())
      .filter(Boolean);

    if (!enabled || orderNotifyOff || !token || targets.length === 0) {
      return { sent: 0, skipped: true as const };
    }

    const lines = [
      "🛒 <b>New order received</b>",
      `<b>Product:</b> ${order.product_name}`,
      `<b>Package:</b> ${order.package_label}`,
      `<b>Amount:</b> ৳${order.price}`,
      `<b>Payment:</b> ${order.payment_method}`,
      order.account_link ? `<b>Account:</b> ${order.account_link}` : null,
      `<b>Order ID:</b> <code>${order.id}</code>`,
      `<b>Customer:</b> ${String(context.claims?.email ?? context.userId)}`,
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
