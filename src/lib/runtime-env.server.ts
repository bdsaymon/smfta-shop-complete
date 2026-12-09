// Server-only runtime environment store.
//
// Env values are kept in the `app_config` table so an admin can change them
// from the panel without restarting the server. process.env still wins as the
// baseline: a runtime override only replaces a variable that is already
// defined, so a fresh checkout behaves exactly like it did before.
//
// Never return secret values to the browser — see `maskEnvValue`.

import { createAppDbAdminClient } from "@/lib/app-db.server";

export type EnvEntry = {
  key: string;
  value: string;
  isSecret: boolean;
  fromProcess: boolean;
};

/** Variables the panel is allowed to manage. Anything else is rejected. */
export const MANAGED_ENV_KEYS = [
  "GEMINI_API_KEY",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_APP_ID",
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_FIRESTORE_DATABASE_ID",
  "VITE_FIREBASE_STORAGE_BUCKET",
  "VITE_SITE_URL",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_ADMIN_CHAT_ID",
  "TELEGRAM_WEBHOOK_SECRET",
  "ZYLOO_API_KEY",
  "ZYLOO_BASE_URL",
  "ZYLOO_MODEL",
] as const;

const SECRET_HINTS = ["KEY", "SECRET", "TOKEN", "PASSWORD"];

export function isSecretKey(key: string): boolean {
  return SECRET_HINTS.some((h) => key.toUpperCase().includes(h));
}

export function isManagedKey(key: string): boolean {
  return (MANAGED_ENV_KEYS as readonly string[]).includes(key);
}

/** Reads a variable: process.env first, then the admin override. */
export async function envValue(key: string): Promise<string | undefined> {
  const base = process.env[key];
  if (base && base.trim()) return base;
  try {
    const dbAdmin = createAppDbAdminClient();
    const { data } = await dbAdmin
      .from("app_config")
      .select("value")
      .eq("key", `env:${key}`)
      .maybeSingle();
    const raw = (data as Record<string, unknown> | null)?.value;
    if (raw == null) return undefined;
    const text =
      typeof raw === "object" && raw && "value" in (raw as object)
        ? String((raw as { value: unknown }).value ?? "")
        : String(raw);
    return text.trim() ? text : undefined;
  } catch (e) {
    console.error("[runtime-env] read failed for", key, e);
    return undefined;
  }
}

/** All managed variables with secrets masked — safe to send to the browser. */
export function maskEnvValue(key: string, value: string): string {
  if (!value) return "";
  if (!isSecretKey(key)) return value;
  if (value.length <= 8) return "•".repeat(8);
  return `${value.slice(0, 4)}${"•".repeat(Math.max(8, value.length - 8))}${value.slice(-4)}`;
}

export async function listRuntimeEnv(): Promise<EnvEntry[]> {
  const out: EnvEntry[] = [];
  let overrides: Record<string, string> = {};
  try {
    const dbAdmin = createAppDbAdminClient();
    const { data } = await dbAdmin
      .from("app_config")
      .select("key,value")
      .like("key", "env:%");
    for (const row of data ?? []) {
      const r = row as Record<string, unknown>;
      const raw = r.value;
      overrides[String(r.key).slice(4)] =
        typeof raw === "object" && raw && "value" in (raw as object)
          ? String((raw as { value: unknown }).value ?? "")
          : String(raw ?? "");
    }
  } catch (e) {
    console.error("[runtime-env] list failed", e);
  }

  const { isFallbackProcessEnv } = await import("@/lib/runtime-env-bridge.server");
  for (const key of MANAGED_ENV_KEYS) {
    const fromProcess = !!process.env[key]?.trim() && !isFallbackProcessEnv(key);
    const value = fromProcess ? String(process.env[key]) : (overrides[key] ?? "");
    out.push({
      key,
      value: maskEnvValue(key, value),
      isSecret: isSecretKey(key),
      fromProcess,
    });
  }
  return out;
}

export type SaveResult = { saved: string[]; rejected: string[] };

/**
 * Writes overrides. A masked value coming back from the panel ("abcd•••wxyz")
 * means "leave the stored secret alone" — we never overwrite a real secret
 * with a mask by accident.
 */
export async function saveRuntimeEnv(input: Record<string, string>): Promise<SaveResult> {
  const dbAdmin = createAppDbAdminClient();
  const saved: string[] = [];
  const rejected: string[] = [];

  for (const [key, rawValue] of Object.entries(input)) {
    if (!isManagedKey(key)) {
      rejected.push(key);
      continue;
    }
    const value = String(rawValue ?? "");
    const { data: existing } = await dbAdmin
      .from("app_config")
      .select("value")
      .eq("key", `env:${key}`)
      .maybeSingle();
    const storedRaw = (existing as Record<string, unknown> | null)?.value;
    const stored =
      typeof storedRaw === "object" && storedRaw && "value" in (storedRaw as object)
        ? String((storedRaw as { value: unknown }).value ?? "")
        : String(storedRaw ?? "");

    const next = value === maskEnvValue(key, stored) && stored ? stored : value;

    const { error } = await dbAdmin.from("app_config").upsert(
      {
        key: `env:${key}`,
        value: { value: next },
        is_public: false,
      } as never,
      { onConflict: "key" },
    );
    if (error) {
      rejected.push(key);
      console.error("[runtime-env] save failed for", key, error.message);
    } else {
      saved.push(key);
    }
  }
  return { saved, rejected };
}
