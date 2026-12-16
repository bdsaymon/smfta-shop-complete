import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

const DEFAULT_ADMIN_EMAIL = "bdsaymon2645@gmail.com";
const DEFAULT_ADMIN_USER_ID = "f52753b6-5dd9-4c4a-9bc1-753bc8281579";
const DEFAULT_ADMIN_NAME = "Saymon Admin";
const ADMIN_TOKEN_PREFIX = "jineshop_adm";
const USER_TOKEN_PREFIX = "jineshop_usr";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const SESSION_COOKIE_NAME = "jineshop_session";

const DATA_DIR =
  process.env.VERCEL === "1"
    ? path.resolve(os.tmpdir(), "smfta-data")
    : path.resolve(process.cwd(), ".data");
const SECRET_FILE = path.resolve(DATA_DIR, "session-secret.key");
const ADMIN_AUTH_FILE = path.resolve(DATA_DIR, "admin-auth.json");

function assertSafeDataPath(target: string): string {
  const resolved = path.resolve(target);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Invalid auth data path");
  }
  return resolved;
}

export type AdminSessionPayload = {
  token: string;
  email: string;
  id: string;
  name: string;
  expiresAt: number;
};

export type UserSessionPayload = {
  token: string;
  email: string;
  id: string;
  name: string;
  role: "admin" | "customer";
  expiresAt: number;
};

type EnvRecord = Record<string, string | undefined>;

export type StoredScryptHash = {
  salt: string;
  hash: string;
};

const g = globalThis as unknown as {
  __jineshopSigningSecret?: string;
  __jineshopSigningSecretMtimeMs?: number;
  __jineshopClaimedAdminHash?: StoredScryptHash | null;
};

function getAdminAuthFilePath(env: EnvRecord = process.env): string {
  const override = (env.JINESHOP_ADMIN_AUTH_FILE || "").trim();
  return assertSafeDataPath(override || ADMIN_AUTH_FILE);
}

/**
 * Deterministic project-scoped key material used as a stable fallback when no
 * ADMIN_SESSION_SECRET env var is configured, so AES-256-GCM encrypted AI keys
 * survive dev-server restarts, ephemeral container resets, and Firestore restore.
 */
function getDeterministicProjectSecret(): string | null {
  try {
    const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as Record<string, unknown>;
    const projectId = String(raw.projectId ?? "").trim();
    const appId = String(raw.appId ?? "").trim();
    const dbId = String(raw.firestoreDatabaseId ?? "").trim();
    if (!projectId || !appId) return null;
    return createHash("sha256")
      .update(`smfta-shop:v1:${projectId}:${appId}:${dbId}`)
      .digest("hex");
  } catch {
    return null;
  }
}

function readDiskSecretIfPresent(): { secret: string; mtimeMs: number } | null {
  try {
    const secretPath = assertSafeDataPath(SECRET_FILE);
    if (!fs.existsSync(secretPath)) return null;
    const stat = fs.statSync(secretPath);
    if (
      g.__jineshopSigningSecret &&
      g.__jineshopSigningSecretMtimeMs === stat.mtimeMs
    ) {
      return { secret: g.__jineshopSigningSecret, mtimeMs: stat.mtimeMs };
    }
    const existing = fs.readFileSync(secretPath, "utf8").trim();
    if (existing.length >= 32) {
      g.__jineshopSigningSecret = existing;
      g.__jineshopSigningSecretMtimeMs = stat.mtimeMs;
      return { secret: existing, mtimeMs: stat.mtimeMs };
    }
  } catch {
    // ignore disk read errors
  }
  return null;
}

function getSigningSecret(env: EnvRecord = process.env): string {
  const configured = (env.ADMIN_SESSION_SECRET || "").trim();
  if (configured) return configured;

  const disk = readDiskSecretIfPresent();
  if (disk) return disk.secret;

  if (g.__jineshopSigningSecret) return g.__jineshopSigningSecret;

  const stable = getDeterministicProjectSecret() ?? randomBytes(32).toString("hex");
  try {
    const secretPath = assertSafeDataPath(SECRET_FILE);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(secretPath, stable, { encoding: "utf8", mode: 0o600 });
    const stat = fs.statSync(secretPath);
    g.__jineshopSigningSecret = stable;
    g.__jineshopSigningSecretMtimeMs = stat.mtimeMs;
    return stable;
  } catch {
    g.__jineshopSigningSecret = stable;
    return stable;
  }
}

function getCandidateDecryptionSecrets(env: EnvRecord = process.env): string[] {
  const seen = new Set<string>();
  const add = (val?: string | null) => {
    const clean = String(val ?? "").trim();
    if (clean.length >= 16) seen.add(clean);
  };
  add(getSigningSecret(env));
  const disk = readDiskSecretIfPresent();
  if (disk) add(disk.secret);
  add(getDeterministicProjectSecret());
  // Read-only legacy fallbacks so keys encrypted before secret stabilization remain readable.
  add(env.SUPABASE_SERVICE_ROLE_KEY);
  add(env.SUPABASE_PUBLISHABLE_KEY);
  add(env.VITE_SUPABASE_PUBLISHABLE_KEY);
  return Array.from(seen);
}

function readClaimedAdminHash(env: EnvRecord = process.env): StoredScryptHash | null {
  if (env !== process.env && !env.JINESHOP_ADMIN_AUTH_FILE) {
    return g.__jineshopClaimedAdminHash ?? null;
  }
  if (g.__jineshopClaimedAdminHash) return g.__jineshopClaimedAdminHash;
  try {
    const file = getAdminAuthFilePath(env);
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as StoredScryptHash;
      if (parsed && typeof parsed.salt === "string" && typeof parsed.hash === "string") {
        g.__jineshopClaimedAdminHash = parsed;
        return parsed;
      }
    }
  } catch {
    // fall through
  }
  return null;
}

function writeClaimedAdminHash(stored: StoredScryptHash, env: EnvRecord = process.env): void {
  g.__jineshopClaimedAdminHash = stored;
  if (env !== process.env && !env.JINESHOP_ADMIN_AUTH_FILE) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const file = getAdminAuthFilePath(env);
    fs.writeFileSync(file, JSON.stringify(stored), { encoding: "utf8", mode: 0o600 });
  } catch {
    // ignore disk errors
  }
}

export function parseSessionCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const raw = part.slice(idx + 1).trim();
      if (!raw) return null;
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

export function buildSessionCookieHeader(token: string | null): string {
  const isProd = process.env.NODE_ENV === "production";
  const secureFlag = isProd ? "; Secure" : "";
  if (!token) {
    return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`;
  }
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureFlag}`;
}

export function hashPasswordScrypt(password: string, salt?: string): StoredScryptHash {
  const usedSalt = salt ?? randomBytes(16).toString("hex");
  const derived = scryptSync(password, usedSalt, 64).toString("hex");
  return { salt: usedSalt, hash: derived };
}

export function verifyPasswordScrypt(password: string, stored: StoredScryptHash): boolean {
  const candidate = scryptSync(password, stored.salt, 64);
  const expected = Buffer.from(stored.hash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const APPROVED_ADMIN_EMAILS = new Set([
  DEFAULT_ADMIN_EMAIL,
  "msftashop@gmail.com",
]);

export function getConfiguredAdminEmail(env: EnvRecord = process.env): string {
  const configured = (env.ADMIN_EMAIL || "").trim().toLowerCase();
  return configured || DEFAULT_ADMIN_EMAIL;
}

export function isApprovedAdminEmail(
  email: string | null | undefined,
  env: EnvRecord = process.env,
): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  const configured = getConfiguredAdminEmail(env);
  return clean === configured || APPROVED_ADMIN_EMAILS.has(clean);
}

export function encryptApiKeyForStorage(
  plainKey: string,
  env: EnvRecord = process.env,
): { encrypted: string; fingerprint: string } {
  const clean = String(plainKey || "").trim();
  if (!clean) return { encrypted: "", fingerprint: "" };
  const keyBuf = createHash("sha256").update(getSigningSecret(env)).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBuf, iv);
  const enc = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const fingerprint =
    clean.length > 8 ? `${clean.slice(0, 4)}••••${clean.slice(-4)}` : "••••••••";
  return {
    encrypted: `enc:v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${enc.toString("base64url")}`,
    fingerprint,
  };
}

export function decryptApiKeyFromStorage(
  stored: string | null | undefined,
  env: EnvRecord = process.env,
): string {
  const raw = String(stored || "").trim();
  if (!raw) return "";
  if (!raw.startsWith("enc:v1:")) return raw;
  const parts = raw.split(":");
  if (parts.length !== 5) return "";
  const iv = Buffer.from(parts[2]!, "base64url");
  const tag = Buffer.from(parts[3]!, "base64url");
  const data = Buffer.from(parts[4]!, "base64url");

  for (const secret of getCandidateDecryptionSecrets(env)) {
    try {
      const keyBuf = createHash("sha256").update(secret).digest();
      const decipher = createDecipheriv("aes-256-gcm", keyBuf, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
      if (plain) return plain;
    } catch {
      // try next candidate secret
    }
  }
  return "";
}

export function isBootstrapAvailable(env: EnvRecord = process.env): boolean {
  if (env.ADMIN_PASSWORD_STRICT === "true" && (env.ADMIN_PASSWORD || "").trim().length >= 6) {
    return false;
  }
  return readClaimedAdminHash(env) === null;
}

function signTokenWithPrefix(
  prefix: string,
  payloadObj: Record<string, unknown>,
  env: EnvRecord = process.env,
): string {
  const payload = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSigningSecret(env))
    .update(`${prefix}.${payload}`)
    .digest("base64url");
  return `${prefix}.${payload}.${sig}`;
}

export function signUserBearerToken(
  userId: string,
  email: string,
  role: "admin" | "customer",
  expiresAt = Date.now() + SESSION_TTL_MS,
  env: EnvRecord = process.env,
): string {
  const prefix = role === "admin" ? ADMIN_TOKEN_PREFIX : USER_TOKEN_PREFIX;
  return signTokenWithPrefix(prefix, { email, userId, role, exp: expiresAt }, env);
}

export function verifyAdminBearerToken(
  token: string | null | undefined,
  env: EnvRecord = process.env,
): { valid: boolean; email?: string; userId?: string; expiresAt?: number } {
  if (!token || typeof token !== "string") return { valid: false };
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts[0] !== ADMIN_TOKEN_PREFIX) return { valid: false };
  const [, payload, sig] = parts;
  if (!payload || !sig) return { valid: false };

  const expectedSig = createHmac("sha256", getSigningSecret(env))
    .update(`${ADMIN_TOKEN_PREFIX}.${payload}`)
    .digest("base64url");
  if (!constantTimeStringEqual(sig, expectedSig)) return { valid: false };

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      email?: unknown;
      userId?: unknown;
      exp?: unknown;
    };
    const exp = Number(parsed.exp ?? 0);
    if (!Number.isFinite(exp) || Date.now() > exp) return { valid: false };
    const email = typeof parsed.email === "string" ? parsed.email.trim().toLowerCase() : "";
    const userId = typeof parsed.userId === "string" ? parsed.userId.trim() : "";
    if (!email || !userId || !isApprovedAdminEmail(email, env)) return { valid: false };
    return { valid: true, email, userId, expiresAt: exp };
  } catch {
    return { valid: false };
  }
}

export function verifyAnyBearerToken(
  token: string | null | undefined,
  env: EnvRecord = process.env,
): {
  valid: boolean;
  isAdmin: boolean;
  email?: string;
  userId?: string;
  expiresAt?: number;
} {
  if (!token || typeof token !== "string") return { valid: false, isAdmin: false };
  const clean = token.trim();
  if (clean.startsWith(`${ADMIN_TOKEN_PREFIX}.`)) {
    const adm = verifyAdminBearerToken(clean, env);
    return { ...adm, isAdmin: adm.valid };
  }
  const parts = clean.split(".");
  if (parts.length !== 3 || parts[0] !== USER_TOKEN_PREFIX) {
    return { valid: false, isAdmin: false };
  }
  const [, payload, sig] = parts;
  if (!payload || !sig) return { valid: false, isAdmin: false };
  const expectedSig = createHmac("sha256", getSigningSecret(env))
    .update(`${USER_TOKEN_PREFIX}.${payload}`)
    .digest("base64url");
  if (!constantTimeStringEqual(sig, expectedSig)) return { valid: false, isAdmin: false };

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      email?: unknown;
      userId?: unknown;
      exp?: unknown;
    };
    const exp = Number(parsed.exp ?? 0);
    if (!Number.isFinite(exp) || Date.now() > exp) return { valid: false, isAdmin: false };
    const email = typeof parsed.email === "string" ? parsed.email.trim().toLowerCase() : "";
    const userId = typeof parsed.userId === "string" ? parsed.userId.trim() : "";
    if (!email || !userId) return { valid: false, isAdmin: false };
    return { valid: true, isAdmin: isApprovedAdminEmail(email, env), email, userId, expiresAt: exp };
  } catch {
    return { valid: false, isAdmin: false };
  }
}

export function authenticateOrBootstrapAdmin(
  email: string,
  password: string,
  env: EnvRecord = process.env,
): {
  ok: boolean;
  claimedOnFirstRun?: boolean;
  session?: AdminSessionPayload;
  error?: string;
} {
  const cleanEmail = (email || "").trim().toLowerCase();
  if (!isApprovedAdminEmail(cleanEmail, env)) {
    return { ok: false, error: "এই ইমেইল দিয়ে অ্যাডমিন প্যানেলে প্রবেশ করা যাবে না।" };
  }
  if (!password || password.length < 6) {
    return { ok: false, error: "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।" };
  }

  const envPassword =
    env.ADMIN_PASSWORD_STRICT === "true" ? (env.ADMIN_PASSWORD || "").trim() : "";
  let claimedOnFirstRun = false;
  const existingHash = readClaimedAdminHash(env);

  if (envPassword.length >= 6) {
    if (!constantTimeStringEqual(password, envPassword)) {
      return { ok: false, error: "ভুল অ্যাডমিন পাসওয়ার্ড।" };
    }
  } else if (existingHash === null) {
    writeClaimedAdminHash(hashPasswordScrypt(password), env);
    claimedOnFirstRun = true;
  } else if (!verifyPasswordScrypt(password, existingHash)) {
    return { ok: false, error: "ভুল অ্যাডমিন পাসওয়ার্ড।" };
  }

  const expiresAt = Date.now() + SESSION_TTL_MS;
  const userId = DEFAULT_ADMIN_USER_ID;
  const token = signTokenWithPrefix(
    ADMIN_TOKEN_PREFIX,
    { email: cleanEmail, userId, role: "admin", exp: expiresAt },
    env,
  );

  return {
    ok: true,
    claimedOnFirstRun,
    session: {
      token,
      email: cleanEmail,
      id: userId,
      name: DEFAULT_ADMIN_NAME,
      expiresAt,
    },
  };
}

export function resetClaimedAdminHashForTest(): void {
  g.__jineshopClaimedAdminHash = null;
}
