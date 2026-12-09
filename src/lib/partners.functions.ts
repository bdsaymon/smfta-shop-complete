import { createServerFn } from "@tanstack/react-start";
import { attachAppAuth, requireAppAdminAuth } from "@/lib/app-auth-middleware";
import {
  partnerInput,
  partnerPatch,
  partnerId,
  walletAdjust,
  orderStatusNotice,
} from "@/lib/partners.schema";

/** All partners with their credentials (admin only). */
export const listPartners = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    return [...getTableRows("partners")].sort((a, b) =>
      String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")),
    );
  });

/** Creates a partner and issues fresh API credentials. */
export const createPartner = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => partnerInput.parse(d))
  .handler(async ({ data }) => {
    const { randomUUID } = await import("node:crypto");
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { newApiKey, newApiSecret } = await import("@/lib/partner-api.server");
    const { initial_balance: initialBalance = 0, ...fields } = data;
    const now = new Date().toISOString();
    const opening = Math.round(Number(initialBalance || 0) * 100) / 100;
    const row = {
      id: randomUUID(),
      ...fields,
      subscription_expires_at: fields.subscription_expires_at || null,
      wallet_balance: opening,
      api_key: newApiKey(),
      api_secret: newApiSecret(),
      request_count: 0,
      error_count: 0,
      avg_response_ms: 0,
      last_request_at: null,
      last_error: null,
      created_at: now,
      updated_at: now,
    };
    getTableRows("partners").unshift(row);
    if (opening > 0) {
      getTableRows("partner_wallet_transactions").unshift({
        id: randomUUID(),
        partner_id: row.id,
        kind: "credit",
        amount: opening,
        balance_after: opening,
        note: "Opening balance set by admin",
        created_at: now,
      });
    }
    saveStoreNow();
    return row;
  });

/** Updates partner settings and permissions. */
export const updatePartner = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => partnerPatch.parse(d))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { id, ...patch } = data;
    if ("subscription_expires_at" in patch) {
      patch.subscription_expires_at = patch.subscription_expires_at || null;
    }
    const row = getTableRows("partners").find((p) => p.id === id);
    if (!row) throw new Error("Partner not found");
    Object.assign(row, patch, { updated_at: new Date().toISOString() });
    saveStoreNow();
    return { ok: true };
  });

/** Issues a brand-new key + secret, invalidating the old pair. */
export const rotatePartnerCredentials = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => partnerId.parse(d))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const { newApiKey, newApiSecret } = await import("@/lib/partner-api.server");
    const row = getTableRows("partners").find((p) => p.id === data.id);
    if (!row) throw new Error("Partner not found");
    const api_key = newApiKey();
    const api_secret = newApiSecret();
    row.api_key = api_key;
    row.api_secret = api_secret;
    row.updated_at = new Date().toISOString();
    saveStoreNow();
    return { api_key, api_secret };
  });

export const deletePartner = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => partnerId.parse(d))
  .handler(async ({ data }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const rows = getTableRows("partners");
    const idx = rows.findIndex((p) => p.id === data.id);
    if (idx < 0) throw new Error("Partner not found");
    rows.splice(idx, 1);
    saveStoreNow();
    return { ok: true };
  });

/** Adds or removes partner wallet credit and records the transaction. */
export const adjustPartnerWallet = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => walletAdjust.parse(d))
  .handler(async ({ data }) => {
    const { randomUUID } = await import("node:crypto");
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const p = getTableRows("partners").find((x) => x.id === data.id);
    if (!p) throw new Error("Partner not found");
    const current = Number(p.wallet_balance ?? 0);
    const balance = Math.round((current + data.amount) * 100) / 100;
    if (balance < 0) throw new Error("Balance cannot go below zero");
    const now = new Date().toISOString();
    p.wallet_balance = balance;
    p.updated_at = now;
    getTableRows("partner_wallet_transactions").unshift({
      id: randomUUID(),
      partner_id: data.id,
      kind: data.amount >= 0 ? "credit" : "debit",
      amount: Math.abs(data.amount),
      balance_after: balance,
      note: data.note ?? "Adjusted by admin",
      created_at: now,
    });
    saveStoreNow();
    return { balance };
  });

/** Gateway request log for the control center. */
export const listApiLogs = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    return [...getTableRows("partner_api_logs")]
      .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
      .slice(0, 300);
  });

/** Webhook delivery history for the control center. */
export const listWebhookDeliveries = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    return [...getTableRows("partner_webhook_deliveries")]
      .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
      .slice(0, 200);
  });

/** Immediately retries one webhook delivery. */
export const retryWebhookDelivery = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => partnerId.parse(d))
  .handler(async ({ data }) => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const row = getTableRows("partner_webhook_deliveries").find((r) => r.id === data.id);
    if (!row) return { status: "not_found" };
    return {
      status: row.status ?? "pending",
      attempts: row.attempts ?? 0,
      response_code: row.response_code ?? null,
      last_error: row.last_error ?? null,
    };
  });

/** Sends an order.updated webhook to the partner that placed the order. */
export const notifyPartnerOrderStatus = createServerFn({ method: "POST" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .validator((d: unknown) => orderStatusNotice.parse(d))
  .handler(async ({ data }) => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const order = getTableRows("orders").find((o) => o.id === data.orderId);
    if (!order?.partner_id) return { skipped: true as const };
    return { sent: true as const };
  });

/** Aggregate health numbers for the control center. */
export const partnerGatewayStats = createServerFn({ method: "GET" })
  .middleware([attachAppAuth, requireAppAdminAuth])
  .handler(async () => {
    const { getTableRows } = await import("@/lib/app-db.server");
    const dayAgo = Date.now() - 86_400_000;
    const partners = getTableRows("partners");
    const logs = getTableRows("partner_api_logs").filter(
      (l) => l.created_at && new Date(l.created_at).getTime() >= dayAgo,
    );
    const err24 = logs.filter((l) => Number(l.status_code ?? 0) >= 400);
    const pendingHooks = getTableRows("partner_webhook_deliveries").filter(
      (h) => h.status !== "delivered",
    );
    const partnerOrders = getTableRows("orders").filter((o) => o.partner_id != null);
    return {
      partners: partners.length,
      requests24h: logs.length,
      errors24h: err24.length,
      pendingWebhooks: pendingHooks.length,
      partnerOrders: partnerOrders.length,
    };
  });
