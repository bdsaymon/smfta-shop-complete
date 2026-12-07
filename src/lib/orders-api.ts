import { supabase } from "@/integrations/supabase/client";

/**
 * Customers never insert into `orders` / `wallet_topups` directly any more. Both go through
 * SECURITY DEFINER database functions that look the real price up in `products`, force
 * status / payment_status, and reject a reused TrxID — so nothing can be tampered with in DevTools.
 */

export type TopupStatus = "pending" | "approved" | "failed" | "manual_review";

export type CreatedOrder = {
  orderId: string;
  price: number;
  createdAt: string;
  couponDiscount?: number;
  redeemDiscount?: number;
};
export type CreatedTopup = {
  topupId: string;
  orderId: string;
  status: TopupStatus;
  reason: string | null;
};

export type CouponQuote = {
  valid: boolean;
  code?: string;
  discountType?: "percent" | "fixed";
  discountValue?: number;
  discountAmount?: number;
  reason?: string;
  minOrderAmount?: number;
};

/** Error with a stable `code` and a message that is safe to show to the customer. */
export class OrderApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const FRIENDLY: Record<string, string> = {
  not_authenticated: "আবার লগইন করুন।",
  invalid_input: "কিছু তথ্য ঠিক নেই বা বেশি লম্বা। যাচাই করে আবার চেষ্টা করুন।",
  unknown_product: "এই প্রোডাক্টটি আর পাওয়া যাচ্ছে না।",
  unknown_package: "এই প্যাকেজটি আর পাওয়া যাচ্ছে না। আবার লোড করে বেছে নিন।",
  duplicate_trx: "এই Transaction ID আগেই জমা দেওয়া হয়েছে।",
  invalid_trx: "সঠিক Transaction ID দিন (কমপক্ষে ৬ অক্ষর)।",
  trx_required: "এই পেমেন্ট মাধ্যমের জন্য Transaction ID আবশ্যক।",
  invalid_price: "এই আইটেমটি এখন অর্ডার করা যাচ্ছে না।",
  invalid_amount: "৫০ থেকে ৫,০০,০০০ এর মধ্যে পরিমাণ দিন।",
  invalid_coupon: "এই কুপন কোডটি প্রযোজ্য নয় বা মেয়াদ শেষ হয়ে গেছে।",
  invalid_redeem: "এই রিডিম কোডটি প্রযোজ্য নয় বা আগেই ব্যবহার করা হয়েছে।",
  already_redeemed: "এই রিডিম কোডটি আপনি আগেই ব্যবহার করেছেন।",
  out_of_stock: "এই প্রোডাক্টের স্টক শেষ হয়ে গেছে।",
  order_pricing_trigger_missing: "অর্ডার এখন সাময়িকভাবে বন্ধ আছে। পরে আবার চেষ্টা করুন।",
  use_create_wallet_topup: "ওয়ালেটে টাকা যোগ করতে Add Money পেজ ব্যবহার করুন।",
};

function toError(raw: string): OrderApiError {
  const hit = Object.keys(FRIENDLY).find((code) => raw.includes(code));
  if (hit) return new OrderApiError(hit, FRIENDLY[hit]!);
  if (/insufficient wallet balance/i.test(raw)) {
    return new OrderApiError(
      "insufficient_balance",
      "ওয়ালেট ব্যালেন্স যথেষ্ট নয়। অনুগ্রহ করে ওয়ালেটে টাকা যোগ করুন।",
    );
  }
  return new OrderApiError("unknown", raw || "কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।");
}

type RpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

async function callRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (supabase as unknown as RpcClient).rpc(fn, args);
  if (error) throw toError(error.message);
  if (data === null || data === undefined) {
    // U1: RPC থেকে খালি রেসপন্স এলে `.order_id` পড়তে গিয়ে আগে ক্র্যাশ
    // হতো ("Cannot read properties of null") — পরিষ্কারভাবে জানানো হয়।
    // v9: লোকাল-ক্লায়েন্ট স্টাব আর নেই; খালি রেসপন্স মানে আসল RPC-ই
    // কিছু ফেরায়নি।
    throw new OrderApiError(
      "empty_response",
      "সার্ভার থেকে কোনো তথ্য পাওয়া যায়নি। আবার চেষ্টা করুন।",
    );
  }
  return data as T;
}

export async function createUserOrder(input: {
  productSlug: string;
  packageLabel: string;
  accountLink: string;
  paymentMethod: string;
  /** Required for gateway payments, omit for "Wallet Pay". */
  trxId?: string;
  /** Optional coupon code; the server re-validates it and applies the discount. */
  couponCode?: string;
  /**
   * v9.3 — optional redeem code (percent-type `redeem_codes` only).
   * The server re-validates it, applies the percent discount and
   * records the redemption — exactly like a coupon. Never pass a
   * credit-type code here; those are redeemed on /codes.
   */
  redeemCode?: string;
}): Promise<CreatedOrder> {
  const row = await callRpc<{
    order_id: string;
    price: number | string;
    created_at: string;
    coupon_discount?: number | string | null;
    redeem_discount?: number | string | null;
  }>("create_user_order", {
    p_product_slug: input.productSlug,
    p_package_label: input.packageLabel,
    p_account_link: input.accountLink,
    p_payment_method: input.paymentMethod,
    p_trx_id: input.trxId ?? null,
    p_coupon_code: input.couponCode?.trim() ? input.couponCode.trim().toUpperCase() : null,
    p_redeem_code: input.redeemCode?.trim() ? input.redeemCode.trim().toUpperCase() : null,
  });
  if (!row || typeof row !== "object" || !row.order_id) {
    throw new OrderApiError(
      "empty_response",
      "অর্ডার তৈরি হয়নি — সার্ভার থেকে কোনো তথ্য পাওয়া যায়নি। আবার চেষ্টা করুন।",
    );
  }
  return {
    orderId: row.order_id,
    price: Number(row.price),
    createdAt: row.created_at,
    couponDiscount: Number(row.coupon_discount ?? 0) || 0,
    redeemDiscount: Number(row.redeem_discount ?? 0) || 0,
  };
}

export async function createWalletTopup(input: {
  amount: number;
  method: string;
  sender: string;
  trxId: string;
}): Promise<CreatedTopup> {
  const row = await callRpc<{
    topup_id: string;
    order_id: string;
    status: TopupStatus;
    reason: string | null;
  }>("create_wallet_topup", {
    p_amount: input.amount,
    p_method: input.method,
    p_sender: input.sender,
    p_trx_id: input.trxId,
  });
  if (!row || typeof row !== "object" || !row.topup_id) {
    throw new OrderApiError(
      "empty_response",
      "টপ-আপ অনুরোধ তৈরি হয়নি — সার্ভার থেকে কোনো তথ্য পাওয়া যায়নি। আবার চেষ্টা করুন।",
    );
  }
  return {
    topupId: row.topup_id,
    orderId: row.order_id,
    status: row.status,
    reason: row.reason ?? null,
  };
}

const COUPON_REASONS: Record<string, string> = {
  empty: "কুপন কোড দিন।",
  not_found: "এই কুপন কোডটি পাওয়া যায়নি।",
  inactive: "এই কুপনটি এখন বন্ধ আছে।",
  not_started: "এই কুপনের মেয়াদ এখনো শুরু হয়নি।",
  expired: "এই কুপনের মেয়াদ শেষ হয়ে গেছে।",
  usage_limit: "এই কুপনের ব্যবহারসীমা শেষ হয়ে গেছে।",
  min_order: "এই কুপনের জন্য সর্বনিম্ন অর্ডার পরিমাণ হয়নি।",
};

/**
 * I5: quote a coupon against the amount the customer is about to pay.
 * Read-only — `create_user_order` re-validates the code and records
 * the redemption, so a stale quote can never change the charged price.
 */
export async function validateCoupon(code: string, amount: number): Promise<CouponQuote> {
  const row = await callRpc<{
    valid: boolean;
    code?: string;
    discount_type?: "percent" | "fixed";
    discount_value?: number | string;
    discount_amount?: number | string;
    reason?: string;
    min_order_amount?: number | string;
  }>("validate_coupon", {
    p_code: code.trim().toUpperCase(),
    p_amount: amount,
  });
  if (!row || typeof row !== "object") {
    throw new OrderApiError(
      "empty_response",
      "কুপন যাচাই করা যায়নি — সার্ভার থেকে কোনো তথ্য পাওয়া যায়নি।",
    );
  }
  return {
    valid: Boolean(row.valid),
    code: row.code,
    discountType: row.discount_type,
    discountValue: row.discount_value == null ? undefined : Number(row.discount_value),
    discountAmount: row.discount_amount == null ? 0 : Number(row.discount_amount),
    reason: row.reason
      ? (COUPON_REASONS[row.reason] ?? row.reason)
      : undefined,
    minOrderAmount:
      row.min_order_amount == null ? undefined : Number(row.min_order_amount),
  };
}

const REDEEM_REASONS: Record<string, string> = {
  empty: "রিডিম কোড দিন।",
  not_found: "এই রিডিম কোডটি পাওয়া যায়নি।",
  inactive: "এই রিডিম কোডটি এখন বন্ধ আছে।",
  usage_limit: "এই রিডিম কোডের ব্যবহারসীমা শেষ হয়ে গেছে।",
  already_redeemed: "এই রিডিম কোডটি আপনি আগেই ব্যবহার করেছেন।",
  not_discount: "এটা ওয়ালেট ক্রেডিট কোড, ছাড়ের কোড নয় — /codes পেজে রিডিম করুন।",
  invalid_value: "এই কোডের মূল্য বোঝা যায়নি।",
  not_authenticated: "আবার লগইন করুন।",
};

/**
 * v9.3 — quote a percent-type redeem code against the amount the
 * customer is about to pay. Read-only, same contract as
 * `validateCoupon`: `create_user_order` re-validates the code and
 * records the redemption, so a stale quote can never change the
 * charged price. Credit-type codes are NOT valid here — they must be
 * redeemed on /codes (`not_discount`).
 */
export async function validateRedeemDiscount(code: string, amount: number): Promise<CouponQuote> {
  const row = await callRpc<{
    valid: boolean;
    code?: string;
    discount_type?: "percent" | "fixed";
    discount_value?: number | string;
    discount_amount?: number | string;
    reason?: string;
  }>("validate_redeem_discount", {
    p_code: code.trim().toUpperCase(),
    p_amount: amount,
  });
  if (!row || typeof row !== "object") {
    throw new OrderApiError(
      "empty_response",
      "রিডিম কোড যাচাই করা যায়নি — সার্ভার থেকে কোনো তথ্য পাওয়া যায়নি।",
    );
  }
  return {
    valid: Boolean(row.valid),
    code: row.code,
    discountType: row.discount_type,
    discountValue: row.discount_value == null ? undefined : Number(row.discount_value),
    discountAmount: row.discount_amount == null ? 0 : Number(row.discount_amount),
    reason: row.reason
      ? (REDEEM_REASONS[row.reason] ?? row.reason)
      : undefined,
  };
}

export type DiscountQuote = {
  /** "coupon" = coupons table, "redeem" = percent-type redeem code. */
  source: "coupon" | "redeem";
  code: string;
  discount: number;
  percent?: number;
};

/**
 * v9.3 — one discount-code box for checkout: a code is first tried
 * as a coupon; only when the coupons table has no such code is it
 * tried as a redeem code. A coupon that exists but is expired (or
 * otherwise invalid) is NOT retried as a redeem code — its own
 * reason is shown. The server re-validates whichever code is applied
 * when the order is created.
 */
export async function quoteDiscountCode(
  codeInput: string,
  amount: number,
): Promise<{ ok: true; quote: DiscountQuote } | { ok: false; reason: string }> {
  const code = codeInput.trim().toUpperCase();
  if (!code) return { ok: false, reason: "কোড দিন।" };
  const coupon = await validateCoupon(code, amount);
  if (coupon.valid) {
    return {
      ok: true,
      quote: {
        source: "coupon",
        code: coupon.code ?? code,
        discount: coupon.discountAmount ?? 0,
        percent:
          coupon.discountType === "percent" ? coupon.discountValue : undefined,
      },
    };
  }
  if (coupon.reason && coupon.reason !== COUPON_REASONS.not_found) {
    return { ok: false, reason: coupon.reason };
  }
  const redeem = await validateRedeemDiscount(code, amount);
  if (redeem.valid) {
    return {
      ok: true,
      quote: {
        source: "redeem",
        code: redeem.code ?? code,
        discount: redeem.discountAmount ?? 0,
        percent: redeem.discountValue,
      },
    };
  }
  return { ok: false, reason: redeem.reason || "এই কোডটি প্রযোজ্য নয়।" };
}
