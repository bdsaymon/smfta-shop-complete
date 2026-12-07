import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin } from "@/lib/admin-guard.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { reviewPaymentLog } from "@/lib/payment-verify.server";

/**
 * Server-function front door for the admin payment-verification page.
 *
 * A1: the page used to import the service-role client straight from
 * browser code, so Verify/Reject could never work. All privileged
 * work now runs here (guarded by requireSupabaseAuth +
 * assertSuperAdmin) and delegates to payment-verify.server.ts, the
 * same engine the SMS matcher uses.
 */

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
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PaymentVerificationLogRow[]> => {
    await assertSuperAdmin(context);
    const { data, error } = await supabaseAdmin
      .from("payment_verification_logs")
      .select("*, order:orders!payment_verification_logs_order_id_fkey(payment_status)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as PaymentVerificationLogRow[];
  });

const reviewSchema = z.object({
  logId: z.string().uuid(),
  action: z.enum(["verify", "reject"]),
  note: z.string().trim().max(500).optional(),
});

export const reviewPaymentVerificationLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => reviewSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    return reviewPaymentLog({
      logId: data.logId,
      action: data.action,
      note: data.note ?? null,
      reviewerId: context.userId,
    });
  });
