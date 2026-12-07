import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// First-run admin setup (/admin/setup) — সার্ভার ফাংশন।
//
// কেন public (auth middleware ছাড়া): প্রথম অ্যাডমিন না থাকলে লগইন করার
// মতো কেউ নেই — setup পেজটাই প্রথম অ্যাডমিন বানায়। নিরাপত্তা এই একটাই
// নিয়মে: admin_access-এ একজনও থাকলে createFirstAdmin সবসময় ফেল করে।
// তাই সেটআপ শেষ হওয়ার পর এই পথ দিয়ে আর কেউ অ্যাডমিন বানাতে পারে না।
// (একই মুহূর্তে দুটো অনুরোধ এলে দুজনই চেক পেরিয়ে যেতে পারে — প্রথম
// সেটআপে এটা গ্রহণযোগ্য ঝুঁকি; সেটআপ শেষে পেজটি /auth-এ পাঠিয়ে দেয়।)

// Item 7 — সার্ভার-সাইড কোয়েরিতে টাইমআউট ছাড়া await রাখা যাবে না
// (branding.functions.ts / catalog-api.ts-এর প্যাটার্ন): Supabase না
// পৌঁছালে পেজ ঝুলে যেত। রিড ৫s; createUser রাইট বলে ১০s।
const SETUP_STATUS_TIMEOUT_MS = 5000;
const CREATE_USER_TIMEOUT_MS = 10_000;

function timeoutAfter(ms: number): Promise<never> {
  return new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`Admin setup request timed out after ${ms}ms`)), ms),
  );
}

export const getAdminSetupStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Item 7 — /admin/setup ~১৫–২০s লাগার আসল কারণ এটাই ছিল: এই
  // `admin_access` কাউন্ট কোয়েরিতে কোনো টাইমআউট ছিল না। Supabase না
  // পৌঁছালে (ব্ল্যাকহোল/ধীর নেটওয়ার্ক) setup পেজের স্পিনার চিরতরে
  // ঝুলত — root loader আগেই ৫s সিলিংয়ে প্যারালাল (branding +
  // maintenance + trust), তাই দেরিটা এখান থেকে আসত। ৫s-এ ফেল করলে
  // ক্লায়েন্টের catch (setup.tsx) BUG-10-এর সৎ "যাচাই করা যায়নি"
  // অবস্থা দেখায় — "অ্যাডমিন নেই" বলে ভুল দাবি করে না।
  const { count, error } = await Promise.race([
    supabaseAdmin
      .from("admin_access")
      .select("user_id", { count: "exact", head: true })
      .abortSignal(AbortSignal.timeout(SETUP_STATUS_TIMEOUT_MS)),
    timeoutAfter(SETUP_STATUS_TIMEOUT_MS),
  ]);
  if (error) throw new Error(error.message);
  // শুধু boolean ফেরানো হয় — কোনো ইউজার তথ্য বাইরে যায় না।
  return { hasAdmin: (count ?? 0) > 0 };
});

export const createFirstAdmin = createServerFn({ method: "POST" })
  .validator(
    z.object({
      email: z.string().trim().toLowerCase().email().max(320),
      password: z.string().min(8).max(128),
      name: z.string().trim().min(1).max(80).default("Admin"),
    }),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { count, error: countErr } = await Promise.race([
      supabaseAdmin
        .from("admin_access")
        .select("user_id", { count: "exact", head: true })
        .abortSignal(AbortSignal.timeout(SETUP_STATUS_TIMEOUT_MS)),
      timeoutAfter(SETUP_STATUS_TIMEOUT_MS),
    ]);
    if (countErr) throw new Error(countErr.message);
    if ((count ?? 0) > 0) {
      throw new Error("একজন অ্যাডমিন ইতিমধ্যে আছে — নতুন অ্যাডমিন বানাতে অ্যাডমিন লগইন করুন।");
    }

    // auth.admin.createUser-এ abortSignal দেওয়া যায় না — race টাইমারেই বাঁধা।
    const { data: created, error: createErr } = await Promise.race([
      supabaseAdmin.auth.admin.createUser({
        email: data.email,
        password: data.password,
        email_confirm: true,
        user_metadata: { full_name: data.name },
      }),
      timeoutAfter(CREATE_USER_TIMEOUT_MS),
    ]);
    if (createErr) throw new Error(createErr.message);
    const userId = created.user?.id;
    if (!userId) throw new Error("অ্যাডমিন তৈরি হয়নি — আবার চেষ্টা করুন।");

    const { error: profileErr } = await Promise.race([
      supabaseAdmin
        .from("profiles")
        .upsert(
          { id: userId, name: data.name, full_name: data.name, email: data.email },
          { onConflict: "id" },
        )
        .abortSignal(AbortSignal.timeout(SETUP_STATUS_TIMEOUT_MS)),
      timeoutAfter(SETUP_STATUS_TIMEOUT_MS),
    ]);
    if (profileErr) throw new Error(profileErr.message);

    // S4: admin_access-ই admin-এর সংজ্ঞা — এটা আগে, তারপর user_roles।
    const { error: accessErr } = await Promise.race([
      supabaseAdmin
        .from("admin_access")
        .upsert({ user_id: userId, email: data.email, note: "First admin (setup page)" }, { onConflict: "user_id" })
        .abortSignal(AbortSignal.timeout(SETUP_STATUS_TIMEOUT_MS)),
      timeoutAfter(SETUP_STATUS_TIMEOUT_MS),
    ]);
    if (accessErr) throw new Error(accessErr.message);
    const { error: roleErr } = await Promise.race([
      supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: userId, role: "admin" }, { onConflict: "user_id,role" })
        .abortSignal(AbortSignal.timeout(SETUP_STATUS_TIMEOUT_MS)),
      timeoutAfter(SETUP_STATUS_TIMEOUT_MS),
    ]);
    if (roleErr) throw new Error(roleErr.message);

    return { email: data.email };
  });
