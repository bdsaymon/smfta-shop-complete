import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdminAuth } from "@/lib/app-auth-middleware";

const saveInput = z.object({
  values: z.record(z.string(), z.string().max(4000)),
});

const MANAGED_KEYS = [
  { key: "VITE_SITE_URL", label: "Public Storefront URL", secret: false },
  { key: "TELEGRAM_BOT_TOKEN", label: "Telegram Bot Token", secret: true },
  { key: "TELEGRAM_ADMIN_CHAT_ID", label: "Telegram Admin Chat ID", secret: false },
];

export const listEnvOverrides = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async () => {
    const { adminReadDb } = await import("@/lib/app-db.server");
    const savedMap = adminReadDb((db) => {
      const m = new Map<string, string>();
      for (const row of db.app_config ?? []) {
        if (String(row.key ?? "").startsWith("env_override:")) {
          const k = String(row.key).slice("env_override:".length);
          const v =
            row.value && typeof row.value === "object" && "value" in row.value
              ? String((row.value as any).value ?? "")
              : String(row.value ?? "");
          m.set(k, v);
        }
      }
      return m;
    });

    return MANAGED_KEYS.map((item) => {
      const val = savedMap.get(item.key) ?? process.env[item.key] ?? "";
      return {
        key: item.key,
        label: item.label,
        secret: item.secret,
        isSet: Boolean(val),
        value: item.secret && val ? "••••••••" : val,
      };
    });
  });

export const saveEnvOverrides = createServerFn({ method: "POST" })
  .middleware([requireAppAdminAuth])
  .validator((d: unknown) => saveInput.parse(d))
  .handler(async ({ data }) => {
    const { adminMutateDb } = await import("@/lib/app-db.server");
    const allowed = new Set(MANAGED_KEYS.map((m) => m.key));
    const now = new Date().toISOString();
    let updated = 0;

    adminMutateDb((db) => {
      db.app_config = db.app_config ?? [];
      for (const [key, rawVal] of Object.entries(data.values)) {
        if (!allowed.has(key)) continue;
        const val = rawVal.trim();
        if (val === "••••••••") continue;
        const cfgKey = `env_override:${key}`;
        const existing = db.app_config.find((r: any) => r.key === cfgKey);
        if (existing) {
          existing.value = { value: val };
          existing.updated_at = now;
        } else {
          db.app_config.push({ key: cfgKey, value: { value: val }, updated_at: now });
        }
        updated += 1;
      }
    });

    return { ok: true, updated };
  });

export const envStatus = createServerFn({ method: "GET" })
  .middleware([requireAppAdminAuth])
  .handler(async () => {
    const { adminReadDb } = await import("@/lib/app-db.server");
    const siteUrl = adminReadDb((db) => {
      const row = (db.app_config ?? []).find((r: any) => r.key === "public_site_url");
      const v = row?.value;
      return v && typeof v === "object" && "value" in v ? String((v as any).value ?? "") : "";
    });
    return {
      connected: true,
      usingPlaceholder: false,
      siteUrl: siteUrl || process.env.VITE_SITE_URL || "",
    };
  });