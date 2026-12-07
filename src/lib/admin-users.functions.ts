import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin } from "@/lib/admin-guard.server";

// A2 + S4 — অ্যাডমিনের ইউজার তৈরি / রোল দেওয়া-নেওয়ার সার্ভার ফাংশন।
// Service-role ক্লায়েন্ট শুধু এখানে (সার্ভারে) ব্যবহার হয়; রুট ফাইল থেকে
// client.server import করা যাবে না (ব্রাউজার বান্ডেলে যায় না)।
// DB ট্রিগার prevent_non_super_admin_elevated_role: user_roles-এ admin /
// moderator লেখার আগে admin_access-এ রো থাকতে হয় — তাই সব পথে
// admin_access FIRST, তারপর user_roles।

const roleSchema = z.enum(["customer", "admin", "moderator", "viewer"]);

export const createAdminUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      name: z.string().trim().min(1).max(80),
      email: z.string().trim().toLowerCase().email().max(320),
      password: z.string().min(6).max(128),
      role: roleSchema,
    }),
  )
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Auth Admin API দিয়ে আসল Auth ইউজার বানানো হয় (email_confirm: true —
    // অ্যাডমিনের হাতে তৈরি অ্যাকাউন্টে মেইল যাচাই লাগে না)।
    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.name },
    });
    if (createErr) throw new Error(createErr.message);
    const userId = created.user?.id;
    if (!userId) throw new Error("ইউজার তৈরি হয়নি — আবার চেষ্টা করুন।");

    // handle_new_user() ট্রিগার ইতিমধ্যে profiles রো বানিয়ে থাকতে পারে;
    // upsert তাই নিরাপদ (referral_code-সহ অন্য কলাম ছোঁয়া হয় না)।
    const { error: profileErr } = await supabaseAdmin
      .from("profiles")
      .upsert(
        { id: userId, name: data.name, full_name: data.name, email: data.email },
        { onConflict: "id" },
      );
    if (profileErr) throw new Error(profileErr.message);

    if (data.role === "admin") {
      // S4: admin_access-ই admin-এর সংজ্ঞা — এটা আগে, তারপর user_roles।
      const { error: accessErr } = await supabaseAdmin
        .from("admin_access")
        .upsert({ user_id: userId, email: data.email, note: "Added from Admin → Users" }, { onConflict: "user_id" });
      if (accessErr) throw new Error(accessErr.message);
      const { error: roleErr } = await supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: userId, role: "admin" }, { onConflict: "user_id,role" });
      if (roleErr) throw new Error(roleErr.message);
    } else if (data.role !== "customer") {
      const { error: roleErr } = await supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: userId, role: data.role }, { onConflict: "user_id,role" });
      if (roleErr) throw new Error(roleErr.message);
    }

    return { id: userId, email: data.email, role: data.role };
  });

// S4 — Roles পেজ থেকে "admin" দেওয়া/নেওয়া। "admin" দিলে admin_access-এ
// রো লেখা হয় (শুধু user_roles লিখলে লগইনে "not authorized" খেতো);
// "admin" নিলে admin_access-এর রো-ও মোছা হয়, নইলে সে অ্যাডমিনই থেকে যেতো।
// moderator/viewer আগের মতো সরাসরি user_roles দিয়ে বদলায়।
export const setAdminRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      userId: z.string().uuid(),
      email: z.string().trim().toLowerCase().email().max(320),
      grant: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    if (data.grant) {
      const { error: accessErr } = await supabaseAdmin
        .from("admin_access")
        .upsert({ user_id: data.userId, email: data.email, note: "Granted from Admin → Roles" }, { onConflict: "user_id" });
      if (accessErr) throw new Error(accessErr.message);
      const { error: roleErr } = await supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: data.userId, role: "admin" }, { onConflict: "user_id,role" });
      if (roleErr) throw new Error(roleErr.message);
    } else {
      const { error: roleErr } = await supabaseAdmin
        .from("user_roles")
        .delete()
        .eq("user_id", data.userId)
        .eq("role", "admin");
      if (roleErr) throw new Error(roleErr.message);
      const { error: accessErr } = await supabaseAdmin
        .from("admin_access")
        .delete()
        .eq("user_id", data.userId);
      if (accessErr) throw new Error(accessErr.message);
    }
    return { ok: true, granted: data.grant };
  });
