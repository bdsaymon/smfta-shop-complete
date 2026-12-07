import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertSuperAdmin } from "@/lib/admin-guard.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { createHash, randomBytes } from "node:crypto";

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Contract: "msfta_pay_" + 36 hex chars. 18 random bytes -> 36 hex chars. */
function generatePaymentApiKey(): string {
  return `msfta_pay_${randomBytes(18).toString("hex")}`;
}

/**
 * Every read/write of payment_api_keys names its columns explicitly.
 * `key_hash` is never selected and never leaves the server — the plain key
 * exists only in the create/rotate response, shown to the admin once.
 */
const PUBLIC_COLUMNS =
  "id,key_prefix,label,status,created_by,created_at,last_used_at,revoked_at";

export type PaymentApiKeyRow = {
  id: string;
  key_prefix: string;
  label: string;
  status: string;
  created_by: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

export const listPaymentApiKeys = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PaymentApiKeyRow[]> => {
    await assertSuperAdmin(context);
    const { data, error } = await supabaseAdmin
      .from("payment_api_keys")
      .select(PUBLIC_COLUMNS)
      .order("created_at", { ascending: false })
      .range(0, 199);
    if (error) throw new Error(error.message);
    return (data ?? []) as PaymentApiKeyRow[];
  });

const createSchema = z.object({
  label: z.string().trim().min(1, "Give the key a label").max(200),
});

export const createPaymentApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => createSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    const plainKey = generatePaymentApiKey();
    const keyHash = sha256(plainKey);
    const keyPrefix = plainKey.slice(0, 16);
    const { data: row, error } = await supabaseAdmin
      .from("payment_api_keys")
      .insert({
        key_hash: keyHash,
        key_prefix: keyPrefix,
        label: data.label,
        created_by: context.userId,
        status: "active",
      })
      .select(PUBLIC_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    // plainKey is returned once and never stored, logged or cached.
    return { key: row as PaymentApiKeyRow, plainKey };
  });

const revokeSchema = z.object({ id: z.string().uuid() });

export const revokePaymentApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => revokeSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    // Both fields in one statement so the revocation is atomic — a key is
    // never left revoked_at-stamped but still status='active'.
    const { data: row, error } = await supabaseAdmin
      .from("payment_api_keys")
      .update({ status: "revoked", revoked_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("status", "active")
      .select(PUBLIC_COLUMNS)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("This key is already revoked or no longer exists.");
    return { key: row as PaymentApiKeyRow };
  });

const rotateSchema = z.object({ id: z.string().uuid() });

export const rotatePaymentApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => rotateSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context);
    const plainKey = generatePaymentApiKey();
    const keyHash = sha256(plainKey);
    const keyPrefix = plainKey.slice(0, 16);
    const { data: row, error } = await supabaseAdmin
      .from("payment_api_keys")
      .update({ key_hash: keyHash, key_prefix: keyPrefix, revoked_at: null, status: "active" })
      .eq("id", data.id)
      .select(PUBLIC_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return { key: row as PaymentApiKeyRow, plainKey };
  });