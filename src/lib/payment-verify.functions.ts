import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdminAuth } from "@/lib/app-auth-middleware";

export type PaymentVerificationLogRow = {
  id: string;
  order_id: string | null;
  user_id: string | null;
  customer_submitted_trx_id: string | null;
  sms_trx_id: string | null;
  trx_key: string | null;
  amount: number | null;
  sms_amount: number | null;
  sender_number: string | null;
  payment_method: string | null;
  raw_sms_text: string | null;
  status: string;
  attempt_no: number;
  note: string | null;
  reviewed_by: string | null;
  created_at: string;
  verified_at: string | null;
  order?: { payment_status: string | null } | null;
};

export const listPaymentVerificationLogs = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async ({ context }): Promise<PaymentVerificationLogRow[]> => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const res = executeDbQuery(
      {
        table: "payment_verification_logs",
        action: "select",
        columns: "*, order:orders(payment_status)",
        orders: [{ col: "created_at", ascending: false }],
        limit: 200,
      },
      { authenticated: true, isAdmin: true, userId: context.userId, email: context.email },
    );
    return (res.data ?? []) as PaymentVerificationLogRow[];
  });

const reviewSchema = z.object({
  logId: z.string().min(1).max(120),
  action: z.enum(["verify", "reject"]),
  note: z.string().trim().max(500).optional(),
});

export const reviewPaymentVerificationLog = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((data: unknown) => reviewSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { executeDbQuery } = await import("@/lib/app-db.server");
    const actor = {
      authenticated: true,
      isAdmin: true,
      userId: context.userId,
      email: context.email,
    };
    const nextStatus = data.action === "verify" ? "verified" : "rejected";
    const now = new Date().toISOString();
    const res = executeDbQuery(
      {
        table: "payment_verification_logs",
        action: "update",
        payload: {
          status: nextStatus,
          note: data.note ?? null,
          reviewed_by: context.userId,
          verified_at: data.action === "verify" ? now : null,
        },
        filters: [{ op: "eq", col: "id", val: data.logId }],
        maybeSingle: true,
      },
      actor,
    );
    if (!res.data) throw new Error("Verification log not found");
    if (res.data.order_id) {
      executeDbQuery(
        {
          table: "orders",
          action: "update",
          payload: {
            payment_status: data.action === "verify" ? "verified" : "failed",
            status: data.action === "verify" ? "processing" : "cancelled",
          },
          filters: [{ op: "eq", col: "id", val: res.data.order_id }],
        },
        actor,
      );
    }
    return { ok: true, status: nextStatus };
  });
