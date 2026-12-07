/**
 * MSFTA SHOP — seed script (server-only, একবার চালানোর জন্য)।
 *
 * যা করে: Supabase Auth Admin API দিয়ে দুটো ইউজার বানায় — শুধু যদি তারা
 * আগে থেকে না থাকে — আর profiles + (অ্যাডমিনের জন্য) admin_access /
 * user_roles রো বসায়:
 *   - অ্যাডমিন:  msftashop@gmail.com   (পাসওয়ার্ড: SEED_ADMIN_PASSWORD)
 *   - ডেমো কাস্টমার: demo@msfta.shop  (পাসওয়ার্ড: SEED_CUSTOMER_PASSWORD)
 *
 * পাসওয়ার্ড কোডে লেখা নেই — শুধু env var থেকে পড়া হয়। env var না
 * থাকলে স্ক্রিপ্ট চলবে না। পাসওয়ার্ড কখনো লগ করা হয় না।
 *
 * চালানো (প্রজেক্ট রুট থেকে):
 *   SEED_ADMIN_PASSWORD='...' SEED_CUSTOMER_PASSWORD='...' npx tsx scripts/seed-users.ts
 * SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY সাধারণত .env.local থেকে পড়া
 * হয়; চাইলে env-এ সরাসরি দিতে পারেন। tsx রেপোতে dependency নয় — npx
 * প্রয়োজনে ডাউনলোড করে নেয়।
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

// --- .env.local পড়া (ছোট পার্সার; dotenv dependency লাগে না) ---
function loadEnvFile(path: string): void {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const [, key, raw] = m;
    if (process.env[key] !== undefined) continue;
    process.env[key] = raw.replace(/^["']|["']$/g, "");
  }
}
loadEnvFile(resolve(process.cwd(), ".env.local"));

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;
const CUSTOMER_PASSWORD = process.env.SEED_CUSTOMER_PASSWORD;

const missing = [
  ...(!SUPABASE_URL ? ["SUPABASE_URL"] : []),
  ...(!SERVICE_ROLE_KEY ? ["SUPABASE_SERVICE_ROLE_KEY"] : []),
  ...(!ADMIN_PASSWORD ? ["SEED_ADMIN_PASSWORD"] : []),
  ...(!CUSTOMER_PASSWORD ? ["SEED_CUSTOMER_PASSWORD"] : []),
];
if (missing.length > 0) {
  console.error(`Seed চালানো যায়নি — env var নেই: ${missing.join(", ")}`);
  console.error(
    "উদাহরণ: SEED_ADMIN_PASSWORD='...' SEED_CUSTOMER_PASSWORD='...' npx tsx scripts/seed-users.ts",
  );
  process.exit(1);
}

const supabaseAdmin = createClient(SUPABASE_URL!, SERVICE_ROLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type SeedUser = {
  email: string;
  password: string;
  name: string;
  isAdmin: boolean;
};

const USERS: SeedUser[] = [
  { email: "msftashop@gmail.com", password: ADMIN_PASSWORD!, name: "MSFTA Admin", isAdmin: true },
  { email: "demo@msfta.shop", password: CUSTOMER_PASSWORD!, name: "Demo Customer", isAdmin: false },
];

async function findUserIdByEmail(email: string): Promise<string | null> {
  let page = 1;
  for (;;) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error(`ইউজার তালিকা পড়া যায়নি: ${error.message}`);
    const found = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (found) return found.id;
    if (data.users.length < 100) return null;
    page += 1;
  }
}

async function seedOne(u: SeedUser): Promise<void> {
  let userId = await findUserIdByEmail(u.email);
  if (userId) {
    console.log(`[seed] আগে থেকেই আছে: ${u.email} — নতুন করে বানানো হয়নি`);
  } else {
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: u.email,
      password: u.password,
      email_confirm: true,
      user_metadata: { full_name: u.name },
    });
    if (error) throw new Error(`${u.email} বানানো যায়নি: ${error.message}`);
    userId = data.user?.id ?? null;
    if (!userId) throw new Error(`${u.email} বানানো যায়নি: id পাওয়া যায়নি`);
    console.log(`[seed] তৈরি হয়েছে: ${u.email}`);
  }

  const { error: profileErr } = await supabaseAdmin
    .from("profiles")
    .upsert({ id: userId, name: u.name, full_name: u.name, email: u.email }, { onConflict: "id" });
  if (profileErr) throw new Error(`${u.email} — profile লেখা যায়নি: ${profileErr.message}`);

  if (u.isAdmin) {
    // S4: admin_access-ই admin-এর সংজ্ঞা — এটা আগে, তারপর user_roles।
    const { error: accessErr } = await supabaseAdmin
      .from("admin_access")
      .upsert({ user_id: userId, email: u.email, note: "Seed admin" }, { onConflict: "user_id" });
    if (accessErr) throw new Error(`${u.email} — admin_access লেখা যায়নি: ${accessErr.message}`);
    const { error: roleErr } = await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: userId, role: "admin" }, { onConflict: "user_id,role" });
    if (roleErr) throw new Error(`${u.email} — user_roles লেখা যায়নি: ${roleErr.message}`);
  }
  console.log(`[seed] প্রস্তুত: ${u.email}${u.isAdmin ? " (admin)" : " (customer)"}`);
}

for (const u of USERS) {
  await seedOne(u);
}
console.log("[seed] শেষ।");
