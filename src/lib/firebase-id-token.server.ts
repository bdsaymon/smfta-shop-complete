/**
 * Cryptographic Firebase ID Token verifier (Spark-compatible, zero Admin SDK IAM).
 *
 * Verifies RS256 signatures against Google's official public x509 certificates
 * for Firebase Auth (`securetoken@system.gserviceaccount.com`) and validates
 * `aud`, `iss`, `exp`, `iat`, `sub`, `email`, and `sign_in_provider`.
 */
import { verify as cryptoVerify } from "node:crypto";
import firebaseAppletConfig from "../../firebase-applet-config.json";

const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  provider: string;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const padLen = (4 - (segment.length % 4)) % 4;
    const base64 = segment.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
    return JSON.parse(Buffer.from(base64, "base64").toString("utf8")) as T;
  } catch {
    return null;
  }
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const padLen = (4 - (segment.length % 4)) % 4;
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  return Buffer.from(base64, "base64");
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }

  const res = await fetch(GOOGLE_CERTS_URL, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Google public certificates (HTTP ${res.status})`);
  }

  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get("cache-control") ?? "";
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;
  cachedCerts = {
    certs,
    expiresAt: now + Math.max(60_000, Math.min(maxAgeMs, 24 * 3600_000)),
  };
  return certs;
}

export async function verifyFirebaseGoogleIdToken(
  idToken: string,
  expectedProjectId?: string,
): Promise<{ ok: true; user: VerifiedFirebaseToken } | { ok: false; error: string }> {
  const projectId =
    expectedProjectId ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    firebaseAppletConfig.projectId;

  const parts = String(idToken || "").trim().split(".");
  if (parts.length !== 3) {
    return { ok: false, error: "Invalid Firebase ID token format" };
  }

  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
    firebase?: { sign_in_provider?: string };
  }>(payloadB64);

  if (!header || !payload) {
    return { ok: false, error: "Malformed Firebase ID token" };
  }
  if (header.alg !== "RS256" || !header.kid) {
    return { ok: false, error: "Unsupported ID token signing algorithm" };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec - 30) {
    return { ok: false, error: "Google sign-in token expired. Please sign in again." };
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    return { ok: false, error: "Invalid token issue timestamp" };
  }
  if (payload.aud !== projectId) {
    return { ok: false, error: "ID token audience does not match this Firebase project" };
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    return { ok: false, error: "ID token issuer does not match this Firebase project" };
  }
  if (!payload.sub || typeof payload.sub !== "string" || payload.sub.length > 128) {
    return { ok: false, error: "ID token missing valid subject UID" };
  }

  let certs = await fetchGooglePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await fetchGooglePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    return { ok: false, error: "Unknown Firebase signing certificate" };
  }

  const signedData = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
  const signature = decodeBase64UrlBuffer(sigB64);
  const validSig = cryptoVerify("RSA-SHA256", signedData, certPem, signature);
  if (!validSig) {
    return { ok: false, error: "Invalid Firebase ID token signature" };
  }

  const email = String(payload.email || "").trim().toLowerCase();
  if (!email) {
    return { ok: false, error: "Verified Google account email is missing" };
  }
  if (payload.email_verified !== true) {
    return { ok: false, error: "Google account email must be verified" };
  }

  const provider = String(payload.firebase?.sign_in_provider || "");
  if (provider && provider !== "google.com") {
    return { ok: false, error: "Token was not issued by Google Sign-In" };
  }

  return {
    ok: true,
    user: {
      uid: payload.sub,
      email,
      emailVerified: true,
      name: payload.name ? String(payload.name).trim() : null,
      picture: payload.picture ? String(payload.picture).trim() : null,
      provider: provider || "google.com",
    },
  };
}
