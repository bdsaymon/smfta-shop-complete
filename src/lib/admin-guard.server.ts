import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type AdminContext = {
  supabase?: { from: (t: string) => any };
  userId: string;
  claims?: Record<string, unknown>;
};

// S4 — admin-এর source of truth: `admin_access` টেবিল। ক্লায়েন্ট
// (src/lib/auth.tsx, src/routes/admin/route.tsx) শুধু এটাই দেখে, সার্ভার
// গার্ডও প্রথমে এটাই দেখে। `super_admins` শুধু legacy fallback — পুরনো
// সেটআপে যারা শুধু ওই টেবিলে ছিল তারা যেন হঠাৎ আটকে না যায়; নতুন করে
// কাউকে অ্যাডমিন করতে হলে `admin_access`-এ রো লিখতে হবে (Roles পেজ /
// Admin → Users দেখো), `super_admins`-এ নয়।
export async function assertSuperAdmin(ctx: AdminContext): Promise<void> {
  const supabase = ctx.supabase ?? supabaseAdmin;

  const { data: access } = await supabase
    .from("admin_access")
    .select("user_id")
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (access) return;

  // Legacy fallback only: super_admins (see comment above).
  const { data: superAdmin } = await supabase
    .from("super_admins")
    .select("id")
    .eq("identifier", ctx.userId)
    .maybeSingle();
  if (superAdmin) return;

  const email = (ctx.claims?.email as string | undefined) ?? undefined;
  if (email) {
    const { data: byEmail } = await supabase
      .from("super_admins")
      .select("id")
      .eq("identifier", email.trim().toLowerCase())
      .maybeSingle();
    if (byEmail) return;
  }

  throw new Error("Forbidden: super-admin access required");
}
