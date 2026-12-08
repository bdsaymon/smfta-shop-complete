import { createServerFn } from "@tanstack/react-start";
import { requireAppAuth } from "@/lib/app-auth-middleware";

export type ReferralRow = {
  id: string;
  status: string;
  bonus_amount: number;
  created_at: string;
  rewarded_at: string | null;
  referred_name?: string;
  referred_spent?: number;
  spend_threshold?: number;
};

export const getMyReferrals = createServerFn({ method: "POST" })
  .middleware([requireAppAuth])
  .handler(async ({ context }) => {
    const { adminReadDb } = await import("@/lib/app-db.server");
    return adminReadDb((db) =>
      (db.referrals ?? [])
        .filter((r: any) => r.referrer_id === context.userId)
        .map((r: any) => ({
          id: String(r.id),
          status: String(r.status ?? "pending"),
          bonus_amount: Number(r.bonus_amount ?? 0),
          created_at: String(r.created_at ?? new Date().toISOString()),
          rewarded_at: r.rewarded_at ?? null,
          referred_name: r.referred_name ?? "Customer",
          referred_spent: Number(r.referred_spent ?? 0),
          spend_threshold: Number(r.spend_threshold ?? 500),
        })),
    ) as ReferralRow[];
  });
