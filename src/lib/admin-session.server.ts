import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const DEFAULT_ADMIN_EMAIL = "bdsaymon2645@gmail.com";
const DEFAULT_ADMIN_USER_ID = "f52753b6-5dd9-4c4a-9bc1-753bc8281579";
const DEFAULT_ADMIN_NAME = "Saymon Admin";
const TOKEN_PREFIX = "jineshop_adm";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export type AdminSessionPayload = {
  token: string;
  email: string;
  id: string;
  name: string;
  expiresAt: number;
};

type EnvRecord = Record<string, string | undefined>;

type StoredScryptHash = {
  salt: string;
  hash: string;
};

let claimedAdminHash: StoredScryptHash | null = null;
let fallbackSigningSecret: string | null = null;

function getSigningSecret(env: EnvRecord = process.env): string {
  const configured = (env.ADMIN_SESSION_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (configured) return configured;
  if (!fallbackSigningSecret) {
    fallbackSigningSecret = randomBytes(32).toString("hex");
  }
  return fallbackSigningSecret;
}

function hashPassword(password: string, salt?: string): StoredScryptHash {
  const usedSalt = salt ?? randomBytes(16).toString("hex");
  const derived = scryptSync(password, usedSalt, 64).toString("hex");
  return { salt: usedSalt, hash: derived };
}

function verifyPasswordAgainstStored(password: string, stored: StoredScryptHash): boolean {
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
  return clean === configured || clean === DEFAULT_ADMIN_EMAIL;
}

export function isBootstrapAvailable(env: EnvRecord = process.env): boolean {
  const envPassword = (env.ADMIN_PASSWORD || "").trim();
  if (envPassword.length >= 6) return false;
  return claimedAdminHash === null;
}

function signAdminBearerToken(
  email: string,
  userId: string,
  expiresAt: number,
  env: EnvRecord = process.env,
): string {
  const payload = Buffer.from(JSON.stringify({ email, userId, exp: expiresAt }), "utf8").toString(
    "base64url",
  );
  const sig = createHmac("sha256", getSigningSecret(env))
    .update(`${TOKEN_PREFIX}.${payload}`)
    .digest("base64url");
  return `${TOKEN_PREFIX}.${payload}.${sig}`;
}

export function verifyAdminBearerToken(
  token: string | null | undefined,
  env: EnvRecord = process.env,
): { valid: boolean; email?: string; userId?: string; expiresAt?: number } {
  if (!token || typeof token !== "string") return { valid: false };
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return { valid: false };
  const [, payload, sig] = parts;
  if (!payload || !sig) return { valid: false };

  const expectedSig = createHmac("sha256", getSigningSecret(env))
    .update(`${TOKEN_PREFIX}.${payload}`)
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

  const envPassword = (env.ADMIN_PASSWORD || "").trim();
  let claimedOnFirstRun = false;

  if (envPassword.length >= 6) {
    if (!constantTimeStringEqual(password, envPassword)) {
      return { ok: false, error: "ভুল অ্যাডমিন পাসওয়ার্ড।" };
    }
  } else if (claimedAdminHash === null) {
    claimedAdminHash = hashPassword(password);
    claimedOnFirstRun = true;
  } else if (!verifyPasswordAgainstStored(password, claimedAdminHash)) {
    return { ok: false, error: "ভুল অ্যাডমিন পাসওয়ার্ড।" };
  }

  const expiresAt = Date.now() + SESSION_TTL_MS;
  const userId = DEFAULT_ADMIN_USER_ID;
  const token = signAdminBearerToken(cleanEmail, userId, expiresAt, env);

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
  claimedAdminHash = null;
}
