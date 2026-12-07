import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  partnerInput,
  partnerPatch,
  partnerId,
  walletAdjust,
  orderStatusNotice,
} from "@/lib/partners.schema";
import { assertAdmin, type AdminCtx } from "@/lib/partners-admin.server";

/** All partners with their credentials (admin only). */
export const listPartners = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("partners")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

/** Creates a partner and issues fresh API credentials. */
export const createPartner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => partnerInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { newApiKey, newApiSecret } = await import("@/lib/partner-api.server");
    const { initial_balance: initialBalance = 0, ...fields } = data;
    const { data: row, error } = await supabaseAdmin
      .from("partners")
      .insert({
        ...fields,
        subscription_expires_at: fields.subscription_expires_at || null,
        wallet_balance: Math.round(Number(initialBalance || 0) * 100) / 100,
        api_key: newApiKey(),
        api_secret: newApiSecret(),
      } as never)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    const opening = Math.round(Number(initialBalance || 0) * 100) / 100;
    if (opening > 0) {
      await supabaseAdmin.from("partner_wallet_transactions").insert({
        partner_id: (row as Record<string, unknown>).id,
        kind: "credit",
        amount: opening,
        balance_after: opening,
        note: "Opening balance set by admin",
      } as never);
    }
    return row;
  });

/** Updates partner settings and permissions. */
export const updatePartner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => partnerPatch.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { id, ...patch } = data;
    if ("subscription_expires_at" in patch) {
      patch.subscription_expires_at = patch.subscription_expires_at || null;
    }
    const { error } = await supabaseAdmin
      .from("partners")
      .update(patch as never)
      .eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Issues a brand-new key + secret, invalidating the old pair. */
export const rotatePartnerCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => partnerId.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { newApiKey, newApiSecret } = await import("@/lib/partner-api.server");
    const api_key = newApiKey();
    const api_secret = newApiSecret();
    const { error } = await supabaseAdmin
      .from("partners")
      .update({ api_key, api_secret } as never)
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { api_key, api_secret };
  });

export const deletePartner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => partnerId.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("partners").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Adds or removes partner wallet credit and records the transaction. */
export const adjustPartnerWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => walletAdjust.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: p, error: readError } = await supabaseAdmin
      .from("partners")
      .select("wallet_balance")
      .eq("id", data.id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    const current = Number((p as Record<string, unknown> | null)?.wallet_balance ?? 0);
    const balance = Math.round((current + data.amount) * 100) / 100;
    if (balance < 0) throw new Error("Balance cannot go below zero");
    const { error } = await supabaseAdmin
      .from("partners")
      .update({ wallet_balance: balance } as never)
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    await supabaseAdmin.from("partner_wallet_transactions").insert({
      partner_id: data.id,
      kind: data.amount >= 0 ? "credit" : "debit",
      amount: Math.abs(data.amount),
      balance_after: balance,
      note: data.note ?? "Adjusted by admin",
    } as never);
    return { balance };
  });

/** Gateway request log for the control center. */
export const listApiLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("partner_api_logs")
      .select("id,partner_id,api_key_prefix,method,path,status_code,response_ms,ip,error,created_at")
      .order("created_at", { ascending: false })
      .limit(300);
    return data ?? [];
  });

/** Webhook delivery history for the control center. */
export const listWebhookDeliveries = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("partner_webhook_deliveries")
      .select(
        "id,partner_id,order_id,event,url,status,attempts,response_code,last_error,next_retry_at,delivered_at,created_at",
      )
      .order("created_at", { ascending: false })
      .limit(200);
    return data ?? [];
  });

/** Immediately retries one webhook delivery. */
export const retryWebhookDelivery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => partnerId.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { attemptDelivery } = await import("@/lib/partner-api.server");
    await attemptDelivery(data.id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("partner_webhook_deliveries")
      .select("status,attempts,response_code,last_error")
      .eq("id", data.id)
      .maybeSingle();
    return row ?? { status: "unknown" };
  });

/** Sends an order.updated webhook to the partner that placed the order. */
export const notifyPartnerOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => orderStatusNotice.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select(
        "id,partner_id,product_slug,product_name,package_label,price,status,external_ref,delivery_payload,created_at",
      )
      .eq("id", data.orderId)
      .maybeSingle();
    const row = (order ?? {}) as Record<string, unknown>;
    if (!row.partner_id) return { skipped: true as const };
    const { dispatchWebhook } = await import("@/lib/partner-api.server");
    await dispatchWebhook({
      partnerId: String(row.partner_id),
      orderId: String(row.id),
      event: `order.${data.status}`,
      payload: { ...row, currency: "BDT" },
    });
    return { sent: true as const };
  });

/** Aggregate health numbers for the control center. */
export const partnerGatewayStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as unknown as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const [partners, reqs24, err24, pendingHooks, partnerOrders] = await Promise.all([
      supabaseAdmin.from("partners").select("id", { count: "exact", head: true }),
      supabaseAdmin
        .from("partner_api_logs")
        .select("id", { count: "exact", head: true })
        .gte("created_at", dayAgo),
      supabaseAdmin
        .from("partner_api_logs")
        .select("id", { count: "exact", head: true })
        .gte("created_at", dayAgo)
        .gte("status_code", 400),
      supabaseAdmin
        .from("partner_webhook_deliveries")
        .select("id", { count: "exact", head: true })
        .neq("status", "delivered"),
      supabaseAdmin
        .from("orders")
        .select("id", { count: "exact", head: true })
        .not("partner_id", "is", null),
    ]);
    return {
      partners: partners.count ?? 0,
      requests24h: reqs24.count ?? 0,
      errors24h: err24.count ?? 0,
      pendingWebhooks: pendingHooks.count ?? 0,
      partnerOrders: partnerOrders.count ?? 0,
    };
  });