import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdminAuth } from "@/lib/app-auth-middleware";

const idSchema = z.object({ id: z.string().min(1).max(120) });

export const TOPUP_STATUSES = ["pending", "approved", "failed", "manual_review"] as const;

const listSchema = z
  .object({ status: z.enum(TOPUP_STATUSES).optional() })
  .optional()
  .default({});

export type AdminWalletTopup = {
  id: string;
  user_id: string;
  order_id: string | null;
  amount: number;
  method: string | null;
  sender: string | null;
  trx_id: string | null;
  trx_key: string | null;
  status: string;
  matched_sms: string | null;
  approved_by: string | null;
  approved_at: string | null;
  note: string | null;
  created_at: string;
};

export const listAdminWalletTopups = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => listSchema.parse(d ?? {}))
  .handler(async ({ data, context }): Promise<AdminWalletTopup[]> => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const filters = data.status ? [{ op: "eq" as const, col: "status", val: data.status }] : [];
    const res = executeDbQuery(
      {
        table: "wallet_topups",
        action: "select",
        filters,
        orders: [{ col: "created_at", ascending: false }],
        limit: 200,
      },
      { authenticated: true, isAdmin: true, userId: context.userId, email: context.email },
    );
    return (res.data ?? []) as AdminWalletTopup[];
  });

export const approveAdminWalletTopup = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((data: unknown) => idSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { executeDbRpc } = await import("@/lib/app-db.server");
    const res = executeDbRpc(
      "approve_wallet_topup",
      { _topup_id: data.id, _actor: context.userId, _sms: "Approved in SMFTA SHOP admin" },
      { authenticated: true, isAdmin: true, userId: context.userId, email: context.email },
    );
    if (res.error) throw new Error(res.error.message);
    if (!res.data?.ok) {
      throw new Error(
        res.data?.reason === "already_processed"
          ? "This top-up was already reviewed."
          : "Could not approve this top-up.",
      );
    }
    return res.data;
  });

export const rejectAdminWalletTopup = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((data: unknown) =>
    idSchema
      .extend({
        note: z.string().trim().min(1, "A reason is required").max(500, "Reason is too long"),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const res = executeDbQuery(
      {
        table: "wallet_topups",
        action: "update",
        payload: {
          status: "failed",
          approved_by: context.userId,
          approved_at: new Date().toISOString(),
          note: data.note.trim(),
        },
        filters: [
          { op: "eq", col: "id", val: data.id },
          { op: "eq", col: "status", val: "pending" },
        ],
        maybeSingle: true,
      },
      { authenticated: true, isAdmin: true, userId: context.userId, email: context.email },
    );
    if (res.error) throw new Error(res.error.message);
    if (!res.data) throw new Error("This top-up was already reviewed or no longer exists.");
    return { ok: true };
  });

export const listAdminWalletRefunds = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async ({ context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const res = executeDbQuery(
      {
        table: "wallet_refunds",
        action: "select",
        orders: [{ col: "created_at", ascending: false }],
        limit: 100,
      },
      { authenticated: true, isAdmin: true, userId: context.userId, email: context.email },
    );
    return res.data ?? [];
  });

export const reviewAdminWalletRefund = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((data: unknown) =>
    idSchema
      .extend({ status: z.enum(["approved", "rejected"]), note: z.string().max(500).optional() })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { executeDbQuery, getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const res = executeDbQuery(
      {
        table: "wallet_refunds",
        action: "update",
        payload: {
          status: data.status,
          reviewed_by: context.userId,
          review_note: data.note?.trim() || null,
          reviewed_at: new Date().toISOString(),
        },
        filters: [
          { op: "eq", col: "id", val: data.id },
          { op: "eq", col: "status", val: "pending" },
        ],
        maybeSingle: true,
      },
      { authenticated: true, isAdmin: true, userId: context.userId, email: context.email },
    );
    if (!res.data) throw new Error("This refund was already reviewed or no longer exists.");
    if (data.status === "approved" && res.data.user_id && Number(res.data.amount) > 0) {
      const prof = getTableRows("profiles").find((p) => p.id === res.data.user_id);
      if (prof) {
        prof.balance = Number(prof.balance ?? 0) + Number(res.data.amount);
        saveStoreNow();
      }
    }
    return { ok: true };
  });

export const adjustAdminWalletBalance = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((data: unknown) =>
    z
      .object({
        userId: z.string().min(1).max(120),
        amount: z.number().finite().refine((n) => n !== 0 && Math.abs(n) <= 1_000_000),
        reason: z.string().trim().min(1).max(500),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { getTableRows, saveStoreNow } = await import("@/lib/app-db.server");
    const prof = getTableRows("profiles").find((p) => p.id === data.userId);
    if (!prof) throw new Error("User not found");
    const nextBalance = Math.max(0, Number(prof.balance ?? 0) + data.amount);
    prof.balance = nextBalance;
    prof.updated_at = new Date().toISOString();
    getTableRows("wallet_transactions").unshift({
      id: `tx-${Date.now()}`,
      user_id: data.userId,
      amount: data.amount,
      type: data.amount > 0 ? "credit" : "debit",
      description: data.reason,
      actor_id: context.userId,
      created_at: new Date().toISOString(),
    });
    saveStoreNow();
    return { balance: nextBalance };
  });