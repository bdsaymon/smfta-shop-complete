// v9.1 (H-4) — ওয়ালেট সিঙ্ক (sync on write)।
//
// সমস্যা ছিল: অ্যাডমিন Add Money `payment_methods` টেবিলে লিখত, আর
// চেকআউট/ওয়ালেট `payment_gateways` টেবিল পড়ত — দুই টেবিলের মধ্যে কোনো
// সিঙ্ক ছিল না। অ্যাডমিন bKash নম্বর বদলালে গ্রাহক পুরনো নম্বরে টাকা
// পাঠাতে পারত।
//
// সমাধান (sync on write — কোনো টেবিল মোছা হয়নি, কোনোটাকেই একমাত্র
// সত্যি বলে ঘোষণা করা হয়নি, কোনো মাইগ্রেশনে টেবিল ড্রপ করা হয়নি):
// অ্যাডমিন Add Money-তে মেথড সেভ/আপডেট/টগল করার সময় একই মেথড
// `payment_gateways`-এও লেখা হয় (`syncMethodToGateway`)। চেকআউটের
// পড়ার পথ বদলানো হয়নি — সে আগের মতো `payment_gateways` পড়ে
// (`hooks/use-payment-gateways.ts`)।
//
// মেলানোর নিয়ম (ক্রমানুসারে, প্রথম মিলটাই নেওয়া হয়):
//   1. পুরনো নাম (এডিটে নাম বদলালে আগের নাম দিয়ে মেলে),
//   2. নতুন নাম (case-insensitive, পুরো নাম মিলতে হবে),
//   3. পুরনো অ্যাকাউন্ট নম্বর (নাম + নম্বর দুটোই বদলালে),
//   4. নতুন অ্যাকাউন্ট নম্বর।
// মিললে ওই গেটওয়ে রো আপডেট হয় (নাম, নম্বর, টাইপ, নির্দেশনা, চালু/বন্ধ);
// না মিললে নতুন গেটওয়ে রো বানানো হয়। আপডেটে গেটওয়ের fee / logo /
// network / sort_order ছোঁয়া হয় না — সেগুলো Payments পেজের সম্পত্তি।
// মেথড মুছলে গেটওয়ে রো মোছা হয় না — v9.3 থেকে `disableGatewayForMethod`
// সেটা `status='inactive'` করে দেয়, যাতে চেকআউটে আর না দেখায় কিন্তু
// ডেটা ও আগের অর্ডারের রেফারেন্স থাকে। `payment_gateways`-এ আলাদা
// `is_active` কলাম নেই — চালু/বন্ধের একমাত্র সত্যি আগেই `status`,
// আর চেকআউট (`usePaymentGateways`) `status='active'` ফিল্টার করে;
// তাই নতুন ফ্ল্যাগ যোগ করা হয়নি।
//
// সিঙ্ক ফেল করলে মূল সেভ ব্যর্থ হয় না — কলারকে warning toast দেখাতে
// হয়, যাতে অ্যাডমিন জানতে পারে চেকআউটে নতুন নম্বর যায়নি।

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

// `payment_methods` is not in the generated Database types, so its
// queries use this escape hatch (same pattern as admin/add-money.tsx).
type AnyClient = {
  from: (table: string) => any;
};

export type PaymentMethodLike = {
  name: string;
  account_number: string;
  account_type: string;
  description: string;
  is_active: boolean;
};

export type SyncResult =
  | { matched: "updated"; gatewayId: string }
  | { matched: "inserted"; gatewayId: string };

// payment_methods.account_type → payment_gateways.type।
// "Mobile Banking" / "bank" / "crypto" / "other" — Payments পেজের
// টাইপ তালিকার সাথে মিলিয়ে রাখা হয়েছে।
export function gatewayTypeForMethod(method: PaymentMethodLike): string {
  const name = method.name.trim().toLowerCase();
  if (name.includes("bank") || method.account_type === "Bank") return "bank";
  if (
    name.includes("crypto") ||
    name.includes("usdt") ||
    name.includes("btc") ||
    name.includes("binance") ||
    method.account_type === "Crypto"
  ) {
    return "crypto";
  }
  // Personal / Agent — bKash, Nagad, Rocket ও অন্যান্য মোবাইল ব্যাংকিং।
  return "Mobile Banking";
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

async function findGatewayId(
  client: SupabaseClient<Database>,
  name: string,
  accountNumber: string,
): Promise<string | null> {
  const trimmedName = name.trim();
  if (trimmedName) {
    const { data } = await client
      .from("payment_gateways")
      .select("id")
      .ilike("name", escapeLikePattern(trimmedName))
      .limit(1)
      .maybeSingle();
    if (data) return data.id;
  }
  const trimmedNumber = accountNumber.trim();
  if (trimmedNumber) {
    const { data } = await client
      .from("payment_gateways")
      .select("id")
      .eq("account_value", trimmedNumber)
      .limit(1)
      .maybeSingle();
    if (data) return data.id;
  }
  return null;
}

export async function syncMethodToGateway(
  client: SupabaseClient<Database>,
  method: PaymentMethodLike,
  previous?: { name: string; account_number: string },
): Promise<SyncResult> {
  const name = method.name.trim();
  const accountNumber = method.account_number.trim();
  const status = method.is_active ? "active" : "inactive";
  const type = gatewayTypeForMethod(method);

  // পুরনো নাম/নম্বর দিয়ে আগে মেলাও — এডিটে নাম ও নম্বর দুটোই বদলালে
  // নতুন নাম/নম্বরে পুরনো গেটওয়ে রো আর মিলবে না, ফলে ভুল করে নতুন
  // রো বানিয়ে পুরনো (ভুল) নম্বর চেকআউটে রেখে দেওয়া হতো।
  let gatewayId: string | null = null;
  if (previous) {
    gatewayId = await findGatewayId(client, previous.name, previous.account_number);
  }
  if (!gatewayId) {
    gatewayId = await findGatewayId(client, name, accountNumber);
  }

  if (gatewayId) {
    const { error } = await client
      .from("payment_gateways")
      .update({
        name,
        type,
        account_value: accountNumber || null,
        instructions: method.description.trim() || null,
        status,
      })
      .eq("id", gatewayId);
    if (error) throw new Error(error.message);
    return { matched: "updated", gatewayId };
  }

  const { data, error } = await client
    .from("payment_gateways")
    .insert({
      name,
      type,
      fee: "0%",
      status,
      account_value: accountNumber || null,
      instructions: method.description.trim() || null,
      network: null,
      logo_url: null,
      sort_order: 0,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return { matched: "inserted", gatewayId: data.id };
}

// v9.3 — মেথড মুছলে মিলে যাওয়া গেটওয়ে রো মুছে ফেলা হয় না, বন্ধ
// করা হয় (`status='inactive'`)। চেকআউট শুধু `status='active'`
// গেটওয়ে পড়ে (`hooks/use-payment-gateways.ts`), তাই বন্ধ গেটওয়ে
// আর দেখাবে না — কিন্তু রো ও আগের অর্ডারের রেফারেন্স থেকে যায়।
// মিল না পেলে কিছুই করা হয় না (গেটওয়ে-অনলি রো ছোঁয়া হয় না)।
// `payment_gateways`-এ `is_active` কলাম নেই — `status`-ই চালু/বন্ধের
// একমাত্র সত্যি, তাই নতুন ফ্ল্যাগ যোগ করা হয়নি।

export type DisableResult =
  | { matched: "disabled"; gatewayId: string }
  | { matched: "none" };

export async function disableGatewayForMethod(
  client: SupabaseClient<Database>,
  method: PaymentMethodLike,
  previous?: { name: string; account_number: string },
): Promise<DisableResult> {
  let gatewayId: string | null = null;
  if (previous) {
    gatewayId = await findGatewayId(client, previous.name, previous.account_number);
  }
  if (!gatewayId) {
    gatewayId = await findGatewayId(client, method.name, method.account_number);
  }
  if (!gatewayId) return { matched: "none" };

  const { error } = await client
    .from("payment_gateways")
    .update({ status: "inactive" })
    .eq("id", gatewayId);
  if (error) throw new Error(error.message);
  return { matched: "disabled", gatewayId };
}

// v9.2 — reverse sync (Payments page → Add Money).
//
// The forward sync above covers Add Money → checkout. But the Payments
// page edits `payment_gateways` directly, and nothing mirrored those
// edits back: an admin changing a receiver number in Payments left the
// matching `payment_methods` row (Add Money panel + manual top-up
// records) showing the OLD number.
//
// `syncGatewayToMethod` closes that direction with the same rules as
// the forward sync, mirrored: match by previous name / previous
// account number first, then new name / new account number. When a
// matching method exists it is updated (name, number, type,
// instructions, on/off); fee / logo / network / sort_order stay
// Payments-page property, as before. When NO method matches, nothing
// is created — a gateway-only row (e.g. a crypto gateway from the
// Crypto page, or an STC/Bank gateway with no Add Money method) must
// not conjure a method in the Add Money list. Deleting a gateway never
// deletes a method. Either table may still be edited on its own; the
// sync only runs on save, best-effort, and never fails the save.

export type GatewayLike = {
  name: string;
  account_value: string | null;
  type: string;
  instructions: string | null;
  status: string;
};

export type MethodSyncResult =
  | { matched: "updated"; methodId: string }
  | { matched: "none" };

// payment_gateways.type → payment_methods.account_type.
export function accountTypeForGateway(gateway: GatewayLike): string {
  const type = gateway.type.trim().toLowerCase();
  if (type === "bank" || type === "manual_bank") return "Bank";
  if (type === "crypto") return "Crypto";
  if (type === "card") return "Bank";
  return "Personal";
}

async function findMethodId(
  db: AnyClient,
  name: string,
  accountNumber: string,
): Promise<string | null> {
  const trimmedName = name.trim();
  if (trimmedName) {
    const { data } = await db
      .from("payment_methods")
      .select("id")
      .ilike("name", escapeLikePattern(trimmedName))
      .limit(1)
      .maybeSingle();
    if (data) return data.id;
  }
  const trimmedNumber = accountNumber.trim();
  if (trimmedNumber) {
    const { data } = await db
      .from("payment_methods")
      .select("id")
      .eq("account_number", trimmedNumber)
      .limit(1)
      .maybeSingle();
    if (data) return data.id;
  }
  return null;
}

export async function syncGatewayToMethod(
  client: SupabaseClient<Database>,
  gateway: GatewayLike,
  previous?: { name: string; account_number: string },
): Promise<MethodSyncResult> {
  // `payment_methods` is not in the generated Database types, so the
  // `(client as any)` escape hatch is used, same as admin/add-money.tsx.
  const db = client as unknown as AnyClient;
  const name = gateway.name.trim();
  const accountNumber = (gateway.account_value ?? "").trim();

  let methodId: string | null = null;
  if (previous) {
    methodId = await findMethodId(db, previous.name, previous.account_number);
  }
  if (!methodId) {
    methodId = await findMethodId(db, name, accountNumber);
  }
  if (!methodId) return { matched: "none" };

  const { error } = await db
    .from("payment_methods")
    .update({
      name,
      account_number: accountNumber,
      account_type: accountTypeForGateway(gateway),
      description: (gateway.instructions ?? "").trim(),
      is_active: gateway.status === "active",
    })
    .eq("id", methodId);
  if (error) throw new Error(error.message);
  return { matched: "updated", methodId };
}
