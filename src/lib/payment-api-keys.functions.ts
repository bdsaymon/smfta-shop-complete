import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createHash, randomBytes } from "node:crypto";
import { requireAppAdminAuth } from "@/lib/app-auth-middleware";

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function generatePaymentApiKey(): string {
  return `jineshop_pay_${randomBytes(18).toString("hex")}`;
}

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

function toPublicRow(r: Record<string, any>): PaymentApiKeyRow {
  return {
    id: String(r.id),
    key_prefix: String(r.key_prefix ?? ""),
    label: String(r.label ?? ""),
    status: String(r.status ?? "active"),
    created_by: r.created_by ?? null,
    created_at: String(r.created_at ?? new Date().toISOString()),
    last_used_at: r.last_used_at ?? null,
    revoked_at: r.revoked_at ?? null,
  };
}

export const listPaymentApiKeys = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async (): Promise<PaymentApiKeyRow[]> => {
    const { adminReadDb } = await import("@/lib/app-db.server");
    return adminReadDb((db) =>
      [...(db.payment_api_keys ?? [])]
        .sort((a: any, b: any) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
        .slice(0, 200)
        .map(toPublicRow),
    );
  });

const createSchema = z.object({
  label: z.string().trim().min(1, "Give the key a label").max(200),
});

export const createPaymentApiKey = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => createSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { adminMutateDb } = await import("@/lib/app-db.server");
    const plainKey = generatePaymentApiKey();
    const keyHash = sha256(plainKey);
    const keyPrefix = plainKey.slice(0, 16);
    const row = adminMutateDb((db) => {
      db.payment_api_keys = db.payment_api_keys ?? [];
      const created = {
        id: `pk-${Date.now()}-${randomBytes(4).toString("hex")}`,
        key_hash: keyHash,
        key_prefix: keyPrefix,
        label: data.label,
        created_by: context.userId,
        status: "active",
        created_at: new Date().toISOString(),
        last_used_at: null,
        revoked_at: null,
      };
      db.payment_api_keys.push(created);
      return toPublicRow(created);
    });
    return { key: row, plainKey };
  });

const idSchema = z.object({ id: z.string().min(1).max(120) });

export const revokePaymentApiKey = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    const { adminMutateDb } = await import("@/lib/app-db.server");
    const row = adminMutateDb((db) => {
      const found = (db.payment_api_keys ?? []).find(
        (r: any) => r.id === data.id && r.status === "active",
      );
      if (!found) throw new Error("This key is already revoked or no longer exists.");
      found.status = "revoked";
      found.revoked_at = new Date().toISOString();
      return toPublicRow(found);
    });
    return { key: row };
  });

export const rotatePaymentApiKey = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data }) => {
    const { adminMutateDb } = await import("@/lib/app-db.server");
    const plainKey = generatePaymentApiKey();
    const keyHash = sha256(plainKey);
    const keyPrefix = plainKey.slice(0, 16);
    const row = adminMutateDb((db) => {
      const found = (db.payment_api_keys ?? []).find((r: any) => r.id === data.id);
      if (!found) throw new Error("Key not found.");
      found.key_hash = keyHash;
      found.key_prefix = keyPrefix;
      found.revoked_at = null;
      found.status = "active";
      return toPublicRow(found);
    });
    return { key: row, plainKey };
  });