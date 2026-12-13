/**
 * Server-only Telegram Bot credential resolver and AES-256-GCM encrypted store.
 *
 * Priority order:
 *   1. Server environment variables (process.env.TELEGRAM_BOT_TOKEN,
 *      process.env.TELEGRAM_ADMIN_CHAT_ID, process.env.TELEGRAM_WEBHOOK_SECRET)
 *   2. AES-256-GCM encrypted server-side rows in `app_config`
 *      (`telegram_secret:bot_token`, `telegram_secret:admin_chat_id`,
 *       `telegram_secret:webhook_secret`)
 *   3. Legacy `env:TELEGRAM_*` or `telegram_bot_token` / `telegram_admin_chat_id`
 *      rows in `app_config` (server-side only, never returned raw to clients).
 *
 * Raw secrets are NEVER returned to frontend code — only booleans, source tags,
 * and masked fingerprints are exposed to authenticated admin routes.
 */
import { randomBytes } from "node:crypto";
import {
  decryptApiKeyFromStorage,
  encryptApiKeyForStorage,
} from "@/lib/admin-session.server";
import { getTableRows, saveStoreNow } from "@/lib/app-db.server";
import {
  deleteRowsFromFirestore,
  syncRowsToFirestore,
} from "@/lib/firestore-bridge.server";

export type CredentialSource = "env" | "encrypted_db" | "missing";

export interface ResolvedTelegramConfig {
  token: string;
  adminChatId: string;
  webhookSecret: string;
  configured: boolean;
  missing: string[];
  recommendedMissing: string[];
  sources: {
    token: CredentialSource;
    adminChatId: CredentialSource;
    webhookSecret: CredentialSource;
  };
  masked: {
    token: string | null;
    adminChatId: string | null;
    webhookSecret: string | null;
  };
}

export interface SafeTelegramConfigStatus {
  hasToken: boolean;
  hasAdminChatId: boolean;
  hasSecret: boolean;
  configured: boolean;
  linkedViaPairing: boolean;
  missing: string[];
  recommendedMissing: string[];
  sources: {
    token: CredentialSource;
    adminChatId: CredentialSource;
    webhookSecret: CredentialSource;
  };
  masked: {
    token: string | null;
    adminChatId: string | null;
    webhookSecret: string | null;
  };
}

const SECRET_KEY_BOT_TOKEN = "telegram_secret:bot_token";
const SECRET_KEY_ADMIN_CHAT_ID = "telegram_secret:admin_chat_id";
const SECRET_KEY_WEBHOOK_SECRET = "telegram_secret:webhook_secret";

function unwrapConfigValue(raw: unknown): string {
  if (raw == null) return "";
  if (typeof raw === "object" && "value" in (raw as Record<string, unknown>)) {
    return String((raw as Record<string, unknown>).value ?? "").trim();
  }
  return String(raw).trim();
}

function readDecryptedAppConfig(key: string): string {
  const row = getTableRows("app_config").find((r) => String(r.key) === key);
  if (!row) return "";
  const val = unwrapConfigValue(row.value);
  if (!val) return "";
  if (val.startsWith("enc:v1:")) {
    return decryptApiKeyFromStorage(val).trim();
  }
  return val;
}

export function maskSecretValue(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function maskChatIdValue(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.length <= 4) return "••••";
  return `${"•".repeat(Math.max(3, s.length - 4))}${s.slice(-4)}`;
}

export function getResolvedTelegramConfig(): ResolvedTelegramConfig {
  const envToken = (process.env["TELEGRAM_BOT_TOKEN"] ?? "").trim();
  const dbToken =
    readDecryptedAppConfig(SECRET_KEY_BOT_TOKEN) ||
    readDecryptedAppConfig("env:TELEGRAM_BOT_TOKEN") ||
    readDecryptedAppConfig("telegram_bot_token");
  const token = envToken || dbToken;
  const tokenSource: CredentialSource = envToken
    ? "env"
    : dbToken
      ? "encrypted_db"
      : "missing";

  const envChatId = (process.env["TELEGRAM_ADMIN_CHAT_ID"] ?? "").trim();
  const dbChatId =
    readDecryptedAppConfig(SECRET_KEY_ADMIN_CHAT_ID) ||
    readDecryptedAppConfig("env:TELEGRAM_ADMIN_CHAT_ID") ||
    readDecryptedAppConfig("telegram_admin_chat_id");
  const adminChatId = envChatId || dbChatId;
  const chatIdSource: CredentialSource = envChatId
    ? "env"
    : dbChatId
      ? "encrypted_db"
      : "missing";

  const envWebhookSecret = (process.env["TELEGRAM_WEBHOOK_SECRET"] ?? "").trim();
  const dbWebhookSecret =
    readDecryptedAppConfig(SECRET_KEY_WEBHOOK_SECRET) ||
    readDecryptedAppConfig("env:TELEGRAM_WEBHOOK_SECRET") ||
    readDecryptedAppConfig("telegram_webhook_secret");
  const webhookSecret = envWebhookSecret || dbWebhookSecret;
  const webhookSecretSource: CredentialSource = envWebhookSecret
    ? "env"
    : dbWebhookSecret
      ? "encrypted_db"
      : "missing";

  const missing: string[] = [];
  if (!token) missing.push("TELEGRAM_BOT_TOKEN");
  if (!adminChatId) missing.push("TELEGRAM_ADMIN_CHAT_ID");

  const recommendedMissing: string[] = [];
  if (!webhookSecret) recommendedMissing.push("TELEGRAM_WEBHOOK_SECRET");

  return {
    token,
    adminChatId,
    webhookSecret,
    configured: missing.length === 0,
    missing,
    recommendedMissing,
    sources: {
      token: tokenSource,
      adminChatId: chatIdSource,
      webhookSecret: webhookSecretSource,
    },
    masked: {
      token: maskSecretValue(token),
      adminChatId: maskChatIdValue(adminChatId),
      webhookSecret: maskSecretValue(webhookSecret),
    },
  };
}

/**
 * Ensures a cryptographically strong TELEGRAM_WEBHOOK_SECRET exists server-side
 * whenever a bot token is active, storing it encrypted with AES-256-GCM in
 * `app_config` if `process.env.TELEGRAM_WEBHOOK_SECRET` is not already set.
 */
export function ensureEncryptedTelegramWebhookSecret(): string {
  const existing = getResolvedTelegramConfig();
  if (existing.webhookSecret) return existing.webhookSecret;
  if (!existing.token) return "";

  const generated = randomBytes(24).toString("base64url");
  const row = upsertAppConfigSecretRow(SECRET_KEY_WEBHOOK_SECRET, generated, true);
  saveStoreNow();
  void syncRowsToFirestore("app_config", [row]);
  return generated;
}

export function getSafeTelegramStatus(linkedViaPairing = false): SafeTelegramConfigStatus {
  const initial = getResolvedTelegramConfig();
  if (initial.token && !initial.webhookSecret) {
    ensureEncryptedTelegramWebhookSecret();
  }
  const cfg = getResolvedTelegramConfig();
  return {
    hasToken: Boolean(cfg.token),
    hasAdminChatId: Boolean(cfg.adminChatId) || linkedViaPairing,
    hasSecret: Boolean(cfg.webhookSecret),
    configured: Boolean(cfg.token) && (Boolean(cfg.adminChatId) || linkedViaPairing),
    linkedViaPairing,
    missing: cfg.missing,
    recommendedMissing: cfg.recommendedMissing,
    sources: cfg.sources,
    masked: cfg.masked,
  };
}

function upsertAppConfigSecretRow(
  key: string,
  plainValue: string,
  encrypt: boolean,
): Record<string, any> {
  const rows = getTableRows("app_config");
  const now = new Date().toISOString();
  const storedValue = encrypt
    ? encryptApiKeyForStorage(plainValue).encrypted
    : plainValue;
  const existing = rows.find((r) => String(r.key) === key);
  if (existing) {
    existing.value = { value: storedValue };
    existing.is_public = false;
    existing.updated_at = now;
    return existing;
  }
  const created = {
    id: key,
    key,
    value: { value: storedValue },
    is_public: false,
    created_at: now,
    updated_at: now,
  };
  rows.push(created);
  return created;
}

function removeAppConfigKey(key: string): string[] {
  const rows = getTableRows("app_config");
  const removedIds: string[] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i]?.key) === key) {
      removedIds.push(String(rows[i]?.id || key));
      rows.splice(i, 1);
    }
  }
  return removedIds;
}

export interface SaveTelegramCredentialsInput {
  botToken?: string;
  adminChatId?: string;
  webhookSecret?: string;
  clearBotToken?: boolean;
  clearAdminChatId?: boolean;
  clearWebhookSecret?: boolean;
}

/**
 * Encrypts and persists Telegram credentials server-side in `app_config` (and
 * mirrors to Firestore). Removes legacy plaintext `telegram_bot_token` rows
 * when updating or clearing so plaintext secrets never remain in storage.
 */
export function saveEncryptedTelegramConfig(
  input: SaveTelegramCredentialsInput,
): SafeTelegramConfigStatus {
  const upserted: Record<string, any>[] = [];
  const deletedIds: string[] = [];

  if (input.clearBotToken) {
    deletedIds.push(
      ...removeAppConfigKey(SECRET_KEY_BOT_TOKEN),
      ...removeAppConfigKey("telegram_bot_token"),
      ...removeAppConfigKey("env:TELEGRAM_BOT_TOKEN"),
    );
  } else if (typeof input.botToken === "string" && input.botToken.trim()) {
    const cleanToken = input.botToken.trim();
    if (!/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(cleanToken)) {
      throw new Error(
        "Invalid Telegram Bot Token format. Copy the exact token from @BotFather (e.g. 123456789:AAH...).",
      );
    }
    upserted.push(upsertAppConfigSecretRow(SECRET_KEY_BOT_TOKEN, cleanToken, true));
    // Purge any legacy plaintext token row so secrets stay encrypted only.
    deletedIds.push(...removeAppConfigKey("telegram_bot_token"));
  }

  if (input.clearAdminChatId) {
    deletedIds.push(
      ...removeAppConfigKey(SECRET_KEY_ADMIN_CHAT_ID),
      ...removeAppConfigKey("telegram_admin_chat_id"),
      ...removeAppConfigKey("env:TELEGRAM_ADMIN_CHAT_ID"),
    );
  } else if (typeof input.adminChatId === "string" && input.adminChatId.trim()) {
    const cleanChatId = input.adminChatId.trim();
    if (!/^-?\d{5,20}$/.test(cleanChatId)) {
      throw new Error(
        "Invalid Telegram Admin Chat ID. Use the numeric chat ID (e.g. 123456789 or -1001234567890).",
      );
    }
    upserted.push(upsertAppConfigSecretRow(SECRET_KEY_ADMIN_CHAT_ID, cleanChatId, false));
  }

  if (input.clearWebhookSecret) {
    deletedIds.push(
      ...removeAppConfigKey(SECRET_KEY_WEBHOOK_SECRET),
      ...removeAppConfigKey("telegram_webhook_secret"),
      ...removeAppConfigKey("env:TELEGRAM_WEBHOOK_SECRET"),
    );
  } else if (typeof input.webhookSecret === "string" && input.webhookSecret.trim()) {
    const cleanSecret = input.webhookSecret.trim();
    if (!/^[A-Za-z0-9_-]{8,256}$/.test(cleanSecret)) {
      throw new Error(
        "Invalid Webhook Secret. Use 8–256 characters (letters, numbers, _ or -).",
      );
    }
    upserted.push(upsertAppConfigSecretRow(SECRET_KEY_WEBHOOK_SECRET, cleanSecret, true));
  }

  saveStoreNow();
  if (upserted.length > 0) {
    void syncRowsToFirestore("app_config", upserted);
  }
  if (deletedIds.length > 0) {
    void deleteRowsFromFirestore("app_config", deletedIds);
  }

  return getSafeTelegramStatus();
}
