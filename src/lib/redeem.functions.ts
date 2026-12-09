import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAuth } from "@/lib/app-auth-middleware";
import { parseRedeemValue } from "@/lib/redeem-value";

export type RedeemResult =
  | { kind: "credit"; code: string; amount: number; newBalance: number }
  | { kind: "discount"; code: string; percent: number };

const redeemSchema = z.object({
  code: z.string().trim().min(1, "কোড দিন।").max(60, "কোডটি অনেক লম্বা।"),
});

export const redeemCode = createServerFn({ method: "POST" })
  .middleware([requireAppAuth])
  .validator((data: unknown) => redeemSchema.parse(data))
  .handler(async ({ data, context }): Promise<RedeemResult> => {
    const { adminMutateDb } = await import("@/lib/app-db.server");
    const code = data.code.trim().toUpperCase();

    return adminMutateDb((db) => {
      const codeRow = (db.redeem_codes ?? []).find(
        (r: any) => String(r.code ?? "").toUpperCase() === code,
      );
      if (!codeRow) throw new Error("এই কোডটি পাওয়া যায়নি।");

      const parsed = parseRedeemValue(String(codeRow.value ?? ""));
      if (parsed.kind === "unknown") {
        throw new Error(`এই কোডের মূল্য বোঝা যায়নি — ${parsed.reason}`);
      }
      if (codeRow.status !== "active") {
        throw new Error("এই কোডটি এখন বন্ধ আছে।");
      }
      if (codeRow.usage_limit != null && Number(codeRow.used_count ?? 0) >= Number(codeRow.usage_limit)) {
        throw new Error("এই কোডের ব্যবহারসীমা শেষ হয়ে গেছে।");
      }

      db.redeem_code_redemptions = db.redeem_code_redemptions ?? [];
      const already = db.redeem_code_redemptions.find(
        (r: any) => r.code_id === codeRow.id && r.user_id === context.userId,
      );
      if (already) throw new Error("এই কোডটি আপনি আগেই ব্যবহার করেছেন।");

      if (parsed.kind === "discount") {
        return { kind: "discount" as const, code: String(codeRow.code), percent: parsed.percent };
      }

      const now = new Date().toISOString();
      codeRow.used_count = Number(codeRow.used_count ?? 0) + 1;
      db.redeem_code_redemptions.push({
        id: `rdm-${Date.now()}`,
        code_id: codeRow.id,
        user_id: context.userId,
        kind: "credit",
        amount: parsed.amount,
        percent: null,
        order_id: null,
        created_at: now,
      });

      const prof = (db.profiles ?? []).find((p: any) => p.id === context.userId);
      const nextBal = Number(prof?.balance ?? 0) + parsed.amount;
      if (prof) {
        prof.balance = nextBal;
        prof.updated_at = now;
      }
      db.wallet_transactions = db.wallet_transactions ?? [];
      db.wallet_transactions.push({
        id: `wt-${Date.now()}`,
        user_id: context.userId,
        type: "credit",
        amount: parsed.amount,
        balance_after: nextBal,
        reason: `Redeem code ${codeRow.code} — ৳ ${parsed.amount.toLocaleString("en-IN")} ওয়ালেট ক্রেডিট`,
        created_at: now,
      });

      return {
        kind: "credit" as const,
        code: String(codeRow.code),
        amount: parsed.amount,
        newBalance: nextBal,
      };
    });
  });
