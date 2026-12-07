import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin } from "@/lib/admin-guard.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const uuidSchema = z.object({ id: z.string().uuid() });

/** Statuses the admin UI renders a badge for. */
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

const TOPUP_COLUMNS =
  "id,user_id,order_id,amount,method,sender,trx_id,trx_key,status,matched_sms,approved_by,approved_at,note,created_at";

export const listAdminWalletTopups = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => listSchema.parse(d ?? {}))
  .handler(async ({ data, context }): Promise<AdminWalletTopup[]> => {
    await assertSuperAdmin(context);
    let query = supabaseAdmin
      .from("wallet_topups")
      .select(TOPUP_COLUMNS)
      .order("created_at", { ascending: false })
      .range(0, 199);
    if (data.status) query = query.eq("status", data.status);
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);
    return (rows ?? []) as AdminWalletTopup[];
  });

/**
 * Credits the wallet through approve_wallet_topup, the only sanctioned
 * path. It is SECURITY DEFINER, service_role-only, atomic and idempotent —
 * a second call returns already_processed.
 */
export const approveAdminWalletTopup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => uuidSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    const { data: result, error } = await supabaseAdmin.rpc("approve_wallet_topup", {
      _topup_id: data.id,
      _actor: context.userId,
      _sms: "Approved in MSFTA Shop admin",
    });
    if (error) throw new Error(error.message);
    const response = result as { ok?: boolean; reason?: string } | null;
    if (!response?.ok) {
      throw new Error(
        response?.reason === "already_processed"
          ? "This top-up was already reviewed."
          : "Could not approve this top-up.",
      );
    }
    return result;
  });

/**
 * Rejects a top-up. Writes status='failed' and requires a note so the row
 * always carries a reason. Never touches balances.
 */
export const rejectAdminWalletTopup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    uuidSchema
      .extend({
        note: z
          .string()
          .trim()
          .min(1, "A reason is required")
          .max(500, "Reason is too long"),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    const { data: row, error } = await supabaseAdmin
      .from("wallet_topups")
      .update({
        status: "failed",
        approved_by: context.userId,
        approved_at: new Date().toISOString(),
        note: data.note.trim(),
      })
      .eq("id", data.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("This top-up was already reviewed or no longer exists.");
    return { ok: true };
  });

export const listAdminWalletRefunds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context);
    const { data, error } = await supabaseAdmin.from("wallet_refunds")
      .select("id,user_id,order_id,amount,reason,status,review_note,created_at,reviewed_at")
      .order("created_at", { ascending: false }).range(0, 99);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const reviewAdminWalletRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => uuidSchema.extend({ status: z.enum(["approved", "rejected"]), note: z.string().max(500).optional() }).parse(data))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    const { data: row, error } = await supabaseAdmin.from("wallet_refunds")
      .update({ status: data.status, reviewed_by: context.userId, review_note: data.note?.trim() || null, reviewed_at: new Date().toISOString() })
      .eq("id", data.id).eq("status", "pending").select("id").maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("This refund was already reviewed or no longer exists.");
    return { ok: true };
  });

export const adjustAdminWalletBalance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ userId: z.string().uuid(), amount: z.number().finite().refine((n) => n !== 0 && Math.abs(n) <= 1_000_000), reason: z.string().trim().min(1).max(500) }).parse(data))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    const { data: balance, error } = await supabaseAdmin.rpc("admin_adjust_wallet_balance", {
      _user_id: data.userId, _amount: data.amount, _reason: data.reason, _actor: context.userId,
    } as never);
    if (error) throw new Error(error.message);
    return { balance };
  });