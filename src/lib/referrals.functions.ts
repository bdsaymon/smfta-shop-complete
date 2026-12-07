import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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

// The underlying SECURITY DEFINER function is not executable by signed-in
// users; it runs here through the service-role client, scoped strictly to the
// authenticated caller's own id.
export const getMyReferrals = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("get_my_referrals", {
      _user_id: context.userId,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as ReferralRow[];
  });
