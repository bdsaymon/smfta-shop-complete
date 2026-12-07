import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { parseRedeemValue } from "@/lib/redeem-value";

// v9.3 — ইউজার-সাইড রিডিম (`/codes`)।
//
// একটাই সার্ভার-সাইড পথ: ব্রাউজার থেকে সরাসরি ব্যালান্স লেখা হয়
// না, `redeem_codes` সরাসরি পড়াও হয় না (RLS-এ সাধারণ ইউজারের
// পড়ার অনুমতি নেই — শুধু অ্যাডমিন)। সব যাচাই এখানে, একটাই
// `parseRedeemValue` দিয়ে — দ্বিতীয় কোনো পার্সার নেই।
//
//   - টাকার অঙ্ক → `apply_redeem_credit` RPC (SECURITY DEFINER,
//     service_role-অনলি) এক অ্যাটমিক ধাপে রিডেমশন লেখে,
//     used_count বাড়ায় ও ওয়ালেটে ক্রেডিট দেয়। একই কোড একই
//     ইউজার দুইবার ব্যবহার করতে পারে না (UNIQUE(code_id,
//     user_id) + RPC-র FOR UPDATE লক)।
//   - শতাংশ → এখানে কিছু খরচ হয় না। ছাড়ের কোড চেকআউটের কুপন
//     বক্সে প্রয়োগ হয় (`validate_redeem_discount` + অর্ডার
//     তৈরির সময় সার্ভার-যাচাই); এখানে শুধু যাচাই করে জানানো
//     হয় যে এটা ছাড়ের কোড, কত % ছাড়। আগেভাগে খরচ করে ফেললে
//     চেকআউটে কোডটি আর চলত না।

export type RedeemResult =
  | { kind: "credit"; code: string; amount: number; newBalance: number }
  | { kind: "discount"; code: string; percent: number };

type RedeemCodeRow = {
  id: string;
  code: string;
  value: string;
  usage_limit: number | null;
  used_count: number;
  status: string;
};

const redeemSchema = z.object({
  code: z.string().trim().min(1, "কোড দিন।").max(60, "কোডটি অনেক লম্বা।"),
});

export const redeemCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => redeemSchema.parse(data))
  .handler(async ({ data, context }): Promise<RedeemResult> => {
    const code = data.code.trim().toUpperCase();

    const { data: row, error } = await supabaseAdmin
      .from("redeem_codes")
      .select("id,code,value,usage_limit,used_count,status")
      .eq("code", code)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("এই কোডটি পাওয়া যায়নি।");
    const codeRow = row as unknown as RedeemCodeRow;

    // value-র মানে একটাই জায়গায় ঠিক হয় — parseRedeemValue।
    const parsed = parseRedeemValue(codeRow.value);
    if (parsed.kind === "unknown") {
      throw new Error(`এই কোডের মূল্য বোঝা যায়নি — ${parsed.reason}`);
    }
    if (codeRow.status !== "active") {
      throw new Error("এই কোডটি এখন বন্ধ আছে।");
    }
    if (codeRow.usage_limit != null && codeRow.used_count >= codeRow.usage_limit) {
      throw new Error("এই কোডের ব্যবহারসীমা শেষ হয়ে গেছে।");
    }

    const { data: already, error: alreadyError } = await supabaseAdmin
      .from("redeem_code_redemptions")
      .select("id")
      .eq("code_id", codeRow.id)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (alreadyError) throw new Error(alreadyError.message);
    if (already) {
      throw new Error("এই কোডটি আপনি আগেই ব্যবহার করেছেন।");
    }

    if (parsed.kind === "discount") {
      // ছাড়ের কোড এখানে খরচ হয় না — চেকআউটে প্রয়োগ হবে।
      return { kind: "discount", code: codeRow.code, percent: parsed.percent };
    }

    const { data: newBalance, error: rpcError } = await supabaseAdmin.rpc(
      "apply_redeem_credit",
      {
        _code_id: codeRow.id,
        _user_id: context.userId,
        _amount: parsed.amount,
        _reason: `Redeem code ${codeRow.code} — ৳ ${parsed.amount.toLocaleString("en-IN")} ওয়ালেট ক্রেডিট`,
      },
    );
    if (rpcError) {
      const msg = rpcError.message ?? "";
      if (msg.includes("already_redeemed")) {
        throw new Error("এই কোডটি আপনি আগেই ব্যবহার করেছেন।");
      }
      if (msg.includes("usage_limit")) {
        throw new Error("এই কোডের ব্যবহারসীমা শেষ হয়ে গেছে।");
      }
      if (msg.includes("inactive")) {
        throw new Error("এই কোডটি এখন বন্ধ আছে।");
      }
      if (msg.includes("not_found")) {
        throw new Error("এই কোডটি পাওয়া যায়নি।");
      }
      throw new Error(msg || "রিডিম করা যায়নি।");
    }
    return {
      kind: "credit",
      code: codeRow.code,
      amount: parsed.amount,
      newBalance: Number(newBalance ?? 0),
    };
  });
