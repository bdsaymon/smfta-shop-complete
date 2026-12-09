/**
 * Core matching engine for the auto payment verification system.
 *
 * Two entry points, one authoritative matcher:
 *  - submitCustomerTrx(): customer types the TrxID on the payment page.
 *  - ingestSmsRecord():   Android SMS reader app posts a parsed/raw SMS.
 *
 * Whichever side arrives second triggers the match, so ordering does not
 * matter. Server-only: uses the service-role client and bypasses RLS.
 */
import { createAppDbAdminClient } from "@/lib/app-db.server";
import { normalizeTrx, parsePaymentSms } from "@/lib/payment-sms";

const supabaseAdmin = createAppDbAdminClient();

export type VerifyStatus =
  | "verified"
  | "pending"
  | "duplicate"
  | "manual_review"
  | "mismatch"
  | "failed";

export type VerifyResult = {
  status: VerifyStatus;
  logId: string | null;
  attemptNo: number;
  showWhatsappFallback: boolean;
  message: string;
};

const MAX_ATTEMPTS = 3;
const AMOUNT_TOLERANCE = 0.01;

const MESSAGES: Record<VerifyStatus, string> = {
  verified: "পেমেন্ট যাচাই সম্পন্ন হয়েছে ✅ আপনার অর্ডার প্রসেস হচ্ছে।",
  pending: "TrxID পেয়েছি — পেমেন্ট SMS আসার অপেক্ষায় আছি। কিছুক্ষণের মধ্যেই যাচাই হয়ে যাবে।",
  duplicate: "এই TrxID আগেই ব্যবহার করা হয়েছে। অনুগ্রহ করে সঠিক TrxID দিন।",
  manual_review: "টাকার পরিমাণ মিলছে না — আমাদের টিম ম্যানুয়ালি যাচাই করবে।",
  mismatch: "TrxID মিলছে না। আবার ভালোভাবে দেখে দিন।",
  failed: "যাচাই করা যায়নি। আবার চেষ্টা করুন।",
};

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/**
 * I1: payment verification moves the user-visible order status together
 * with payment_status — a verified payment never leaves the order
 * sitting in `pending`. The stock decrement happens exactly once, on
 * the pending -> processing transition: Wallet Pay orders already
 * decremented stock at creation (create_user_order), so they are
 * skipped here, and wallet-topup tracking orders never hold stock.
 */
async function markOrderVerified(orderId: string | null, userId: string | null) {
  if (!orderId) return;
  const { data: order } = await supabaseAdmin
    .from("orders")
    .select("id, status, product_slug, payment_method")
    .eq("id", orderId)
    .maybeSingle();
  const wasPending = order?.status === "pending";
  await supabaseAdmin
    .from("orders")
    .update({
      payment_status: "verified",
      verified_at: new Date().toISOString(),
      ...(wasPending ? { status: "processing" } : {}),
    })
    .eq("id", orderId);
  if (
    wasPending &&
    order?.product_slug &&
    order.product_slug !== "wallet-topup" &&
    order.payment_method !== "Wallet Pay"
  ) {
    // Atomic, floor-0 decrement; a failure here must never un-verify
    // the payment, so errors are swallowed (stock can be fixed in
    // Inventory — the order itself is already verified).
    try {
      await supabaseAdmin.rpc("decrement_product_stock", {
        p_product_slug: order.product_slug,
        p_reason: `Order ${orderId} payment verified`,
      });
    } catch {
      // Stock is best-effort here; the payment stays verified.
    }
  }
  if (userId) {
    await supabaseAdmin.from("notifications").insert({
      user_id: userId,
      title: "পেমেন্ট যাচাই সম্পন্ন ✅",
      message: "আপনার পেমেন্ট যাচাই হয়েছে। অর্ডার প্রসেস হচ্ছে।",
      type: "order",
      reference_id: orderId,
    });
  }
}

/**
 * I1: a rejected payment cancels the order in the user's eyes too
 * (payment_status 'failed' + status 'cancelled') and tells the user
 * why, instead of leaving the order stuck in `unpaid`/`processing`
 * with no notification.
 */
async function markOrderRejected(
  orderId: string | null,
  userId: string | null,
  note: string | null,
) {
  if (!orderId) return;
  await supabaseAdmin
    .from("orders")
    .update({ payment_status: "failed", status: "cancelled" })
    .eq("id", orderId);
  if (userId) {
    await supabaseAdmin.from("notifications").insert({
      user_id: userId,
      title: "পেমেন্ট প্রত্যাখ্যাত হয়েছে",
      message:
        note?.trim() ||
        "আপনার পেমেন্ট যাচাই করা যায়নি। সঠিক TrxID দিয়ে আবার চেষ্টা করুন বা সাপোর্টে যোগাযোগ করুন।",
      type: "order",
      reference_id: orderId,
    });
  }
}

async function markOrderManualReview(orderId: string | null) {
  if (!orderId) return;
  await supabaseAdmin
    .from("orders")
    .update({ payment_status: "manual_review" })
    .eq("id", orderId);
}

/**
 * Admin review of one verification log, through the server only.
 * Called by `reviewPaymentVerificationLog` (payment-verify.functions).
 * Throws when the log is already reviewed or no longer exists, so the
 * admin page can show a real Bangla error instead of silently doing
 * nothing. Verify and reject both update the log AND the order AND
 * notify the user — never the log alone.
 */
export async function reviewPaymentLog(input: {
  logId: string;
  action?: "verify" | "reject";
  /** Alias for `action` — the Telegram bot calls it `decision`. */
  decision?: "verify" | "reject";
  note?: string | null;
  /** Supabase user id of the reviewer; absent for Telegram reviews. */
  reviewerId?: string;
}): Promise<{
  ok: true;
  status: "verified" | "failed";
  orderId: string | null;
  userId: string | null;
  message: string;
}> {
  const action = input.action ?? input.decision;
  if (!action) throw new Error("Verify না Reject — কোনোটাই দেওয়া হয়নি।");
  const { data: log, error: loadError } = await supabaseAdmin
    .from("payment_verification_logs")
    .select("id, order_id, user_id, status, note")
    .eq("id", input.logId)
    .maybeSingle();
  if (loadError) throw new Error(loadError.message);
  if (!log) throw new Error("এই লগটি আর পাওয়া যায়নি।");
  if (log.status !== "pending" && log.status !== "manual_review") {
    throw new Error("এই পেমেন্টটি ইতিমধ্যে পর্যালোচনা করা হয়েছে।");
  }

  const note =
    input.note?.trim() ||
    (action === "verify" ? "Verified by admin" : "Rejected by admin");

  if (action === "verify") {
    const { error } = await supabaseAdmin
      .from("payment_verification_logs")
      .update({
        status: "verified",
        verified_at: new Date().toISOString(),
        reviewed_by: input.reviewerId,
        note,
      })
      .eq("id", log.id)
      .in("status", ["pending", "manual_review"]);
    if (error) throw new Error(error.message);
    await markOrderVerified(log.order_id, log.user_id);
    return {
      ok: true,
      status: "verified",
      orderId: log.order_id,
      userId: log.user_id,
      message: "পেমেন্ট যাচাই সম্পন্ন হয়েছে ✅",
    };
  }

  const { error } = await supabaseAdmin
    .from("payment_verification_logs")
    .update({
      status: "failed",
      reviewed_by: input.reviewerId,
      note,
    })
    .eq("id", log.id)
    .in("status", ["pending", "manual_review"]);
  if (error) throw new Error(error.message);
  await markOrderRejected(log.order_id, log.user_id, note);
  return {
    ok: true,
    status: "failed",
    orderId: log.order_id,
    userId: log.user_id,
    message: "পেমেন্ট প্রত্যাখ্যান করা হয়েছে।",
  };
}

async function isDuplicateTrx(trxKey: string, exceptLogId?: string) {
  if (!trxKey) return false;
  let q = supabaseAdmin
    .from("payment_verification_logs")
    .select("id")
    .eq("trx_key", trxKey)
    .eq("status", "verified")
    .limit(1);
  if (exceptLogId) q = q.neq("id", exceptLogId);
  const { data } = await q;
  return Boolean(data?.length);
}

/** Customer submits a TrxID for an order. */
export async function submitCustomerTrx(input: {
  orderId: string | null;
  userId: string | null;
  trxId: string;
  expectedAmount: number | null;
  paymentMethod: string | null;
  senderNumber?: string | null;
}): Promise<VerifyResult> {
  const trxKey = normalizeTrx(input.trxId);

  // Attempt counter for this order.
  const { data: prior } = await supabaseAdmin
    .from("payment_verification_logs")
    .select("id, status")
    .eq("order_id", input.orderId ?? "")
    .order("created_at", { ascending: false });
  const attemptNo = (prior?.length ?? 0) + 1;

  if (!trxKey || trxKey.length < 6) {
    return {
      status: "failed",
      logId: null,
      attemptNo,
      showWhatsappFallback: attemptNo >= MAX_ATTEMPTS,
      message: "সঠিক TrxID দিন (কমপক্ষে ৬ অক্ষর)।",
    };
  }

  if (await isDuplicateTrx(trxKey)) {
    const { data: dup } = await supabaseAdmin
      .from("payment_verification_logs")
      .insert({
        order_id: input.orderId,
        user_id: input.userId,
        customer_submitted_trx_id: input.trxId.trim(),
        amount: input.expectedAmount,
        payment_method: input.paymentMethod,
        sender_number: input.senderNumber ?? null,
        status: "duplicate",
        attempt_no: attemptNo,
        note: "TrxID already used by a verified payment",
      })
      .select("id")
      .maybeSingle();
    return {
      status: "duplicate",
      logId: dup?.id ?? null,
      attemptNo,
      showWhatsappFallback: attemptNo >= MAX_ATTEMPTS,
      message: MESSAGES.duplicate,
    };
  }

  // Look for an unconsumed matching SMS.
  const { data: sms } = await supabaseAdmin
    .from("payment_sms_inbox")
    .select("id, trx_id, amount, sender_number, payment_method, raw_sms_text, consumed_at")
    .eq("trx_key", trxKey)
    .is("consumed_at", null)
    .limit(1)
    .maybeSingle();

  let status: VerifyStatus = "pending";
  let note: string | null = "Waiting for payment SMS";

  if (sms) {
    const expected = input.expectedAmount == null ? null : round2(Number(input.expectedAmount));
    const got = sms.amount == null ? null : round2(Number(sms.amount));
    if (expected != null && got != null && Math.abs(expected - got) > AMOUNT_TOLERANCE) {
      status = "manual_review";
      note = `Amount mismatch: expected ${expected}, SMS ${got}`;
    } else {
      status = "verified";
      note = null;
    }
  }

  const { data: log, error } = await supabaseAdmin
    .from("payment_verification_logs")
    .insert({
      order_id: input.orderId,
      user_id: input.userId,
      customer_submitted_trx_id: input.trxId.trim(),
      sms_trx_id: sms?.trx_id ?? null,
      amount: input.expectedAmount,
      sms_amount: sms?.amount ?? null,
      sender_number: sms?.sender_number ?? input.senderNumber ?? null,
      payment_method: sms?.payment_method ?? input.paymentMethod,
      raw_sms_text: sms?.raw_sms_text ?? null,
      status,
      attempt_no: attemptNo,
      note,
      verified_at: status === "verified" ? new Date().toISOString() : null,
    })
    .select("id")
    .maybeSingle();

  if (error) {
    // Unique index rejected a concurrent duplicate verification.
    return {
      status: "duplicate",
      logId: null,
      attemptNo,
      showWhatsappFallback: attemptNo >= MAX_ATTEMPTS,
      message: MESSAGES.duplicate,
    };
  }

  if (sms && log) {
    await supabaseAdmin
      .from("payment_sms_inbox")
      .update({ consumed_at: new Date().toISOString(), matched_log_id: log.id })
      .eq("id", sms.id);
  }

  if (status === "verified") await markOrderVerified(input.orderId, input.userId);
  if (status === "manual_review") await markOrderManualReview(input.orderId);

  // New payment proof → Telegram admin chat (Approve/Reject buttons).
  // Only proofs that still need a human (pending / manual_review) notify;
  // auto-verified and duplicate proofs are already settled.
  // Fire-and-forget: a Telegram failure must never break the payment reply.
  if ((status === "pending" || status === "manual_review") && log) {
    void import("@/lib/telegram-bot.server")
      .then((m) =>
        m.notifyPaymentProofTelegram({
          logId: log.id,
          orderId: input.orderId,
          userId: input.userId,
          trxId: input.trxId.trim(),
          amount: input.expectedAmount,
          paymentMethod: input.paymentMethod,
          senderNumber: input.senderNumber ?? null,
        }),
      )
      .catch(() => {});
  }

  return {
    status,
    logId: log?.id ?? null,
    attemptNo,
    showWhatsappFallback: status !== "verified" && attemptNo >= MAX_ATTEMPTS,
    message: MESSAGES[status],
  };
}

/** Android SMS reader app pushes an incoming payment SMS. */
export async function ingestSmsRecord(input: {
  rawSms?: string | null;
  trxId?: string | null;
  amount?: number | null;
  sender?: string | null;
  method?: string | null;
  apiKeyId?: string | null;
  receivedAt?: string | null;
}): Promise<{ ok: boolean; matched: boolean; status: VerifyStatus | "stored"; reason?: string }> {
  const parsed = input.rawSms ? parsePaymentSms(input.rawSms) : null;
  const trxId = (input.trxId ?? parsed?.trxId ?? "").trim();
  const trxKey = normalizeTrx(trxId);
  if (!trxKey) return { ok: false, matched: false, status: "failed", reason: "no_trx_id" };

  const amount = input.amount ?? parsed?.amount ?? null;
  const sender = input.sender ?? parsed?.sender ?? null;
  const method = (input.method ?? parsed?.method ?? "unknown").toLowerCase();

  const { data: existing } = await supabaseAdmin
    .from("payment_sms_inbox")
    .select("id, consumed_at")
    .eq("trx_key", trxKey)
    .maybeSingle();

  let smsId = existing?.id ?? null;
  if (!existing) {
    const { data: inserted, error } = await supabaseAdmin
      .from("payment_sms_inbox")
      .insert({
        trx_id: trxId,
        amount,
        sender_number: sender,
        payment_method: method,
        raw_sms_text: input.rawSms ?? null,
        api_key_id: input.apiKeyId ?? null,
        received_at: input.receivedAt ?? new Date().toISOString(),
      })
      .select("id")
      .maybeSingle();
    if (error) return { ok: false, matched: false, status: "failed", reason: error.message };
    smsId = inserted?.id ?? null;
  } else if (existing.consumed_at) {
    return { ok: true, matched: false, status: "duplicate", reason: "sms_already_consumed" };
  }

  // Is a customer already waiting on this TrxID?
  const { data: pendingLog } = await supabaseAdmin
    .from("payment_verification_logs")
    .select("id, order_id, user_id, amount")
    .eq("trx_key", trxKey)
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!pendingLog) {
    // No customer is waiting on this TrxID as an ORDER. It may still be a
    // wallet top-up: hand it to the matcher so an incoming SMS settles the
    // top-up immediately instead of leaving it pending for a human.
    //
    // try_credit_wallet_topup is service_role only, atomic and idempotent:
    //   no pending top-up      -> {matched:false, reason:'no_pending_topup'}
    //   top-up but SMS missing -> {matched:false, reason:'sms_not_found'}  (stays pending)
    //   exact TrxID + amount   -> credits once, {matched:true, status:'approved'}
    //   anything doubtful      -> {matched:true, status:'manual_review'}  (never auto-credited)
    const { data: topup, error: topupError } = await supabaseAdmin.rpc("try_credit_wallet_topup", {
      _trx_key: trxKey,
    });

    if (topupError) {
      // Do not fail the whole request: the SMS is safely stored, and a
      // retry can settle it.
      return { ok: true, matched: false, status: "stored", reason: `wallet_match_error: ${topupError.message}` };
    }

    const result = topup as { matched?: boolean; status?: string; reason?: string } | null;
    if (!result?.matched) {
      // "no_pending_topup" simply means this SMS is not relevant to a top-up.
      const reason = result?.reason === "sms_not_found" ? "wallet_topup_still_waiting_for_sms" : undefined;
      return { ok: true, matched: false, status: "stored", reason };
    }
    return {
      ok: true,
      matched: true,
      status: (result.status === "approved"
        ? "verified"
        : result.status === "manual_review"
          ? "manual_review"
          : "failed") as VerifyStatus,
      reason: result.reason,
    };
  }

  if (await isDuplicateTrx(trxKey, pendingLog.id)) {
    await supabaseAdmin
      .from("payment_verification_logs")
      .update({ status: "duplicate", note: "TrxID already verified elsewhere" })
      .eq("id", pendingLog.id);
    return { ok: true, matched: true, status: "duplicate" };
  }

  const expected = pendingLog.amount == null ? null : round2(Number(pendingLog.amount));
  const got = amount == null ? null : round2(Number(amount));
  const mismatch = expected != null && got != null && Math.abs(expected - got) > AMOUNT_TOLERANCE;
  const status: VerifyStatus = mismatch ? "manual_review" : "verified";

  const { error: updErr } = await supabaseAdmin
    .from("payment_verification_logs")
    .update({
      sms_trx_id: trxId,
      sms_amount: amount,
      sender_number: sender,
      payment_method: method,
      raw_sms_text: input.rawSms ?? null,
      status,
      note: mismatch ? `Amount mismatch: expected ${expected}, SMS ${got}` : null,
      verified_at: status === "verified" ? new Date().toISOString() : null,
    })
    .eq("id", pendingLog.id);

  if (updErr) return { ok: true, matched: true, status: "duplicate", reason: updErr.message };

  if (smsId) {
    await supabaseAdmin
      .from("payment_sms_inbox")
      .update({ consumed_at: new Date().toISOString(), matched_log_id: pendingLog.id })
      .eq("id", smsId);
  }

  if (status === "verified") await markOrderVerified(pendingLog.order_id, pendingLog.user_id);
  else await markOrderManualReview(pendingLog.order_id);

  return { ok: true, matched: true, status };
}
