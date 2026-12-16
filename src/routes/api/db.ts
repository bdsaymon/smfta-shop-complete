import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  buildSessionCookieHeader,
  parseSessionCookie,
  verifyAnyBearerToken,
} from "@/lib/admin-session.server";
import {
  approveQueuedProductImageServer,
  authGoogleSignIn,
  authSignIn,
  authSignUp,
  authUpdatePassword,
  executeDbQuery,
  executeDbRpc,
  getActivePrimarySupabaseConfig,
  getTableRows,
  syncStoreToPrimarySupabase,
  type AuthActor,
  type DbQuerySpec,
} from "@/lib/app-db.server";
import { storeImageInFirebaseStorageServer } from "@/lib/firestore-bridge.server";
import { verifyFirebaseGoogleIdToken } from "@/lib/firebase-id-token.server";
import {
  detectImageMagicBytes,
  uploadImageToSupabaseStorage,
} from "@/lib/supabase-sync.server";

async function flushSupabaseIfVercel(tables?: string[]) {
  if (process.env.VERCEL !== "1") return;
  if (!getActivePrimarySupabaseConfig()) return;
  await syncStoreToPrimarySupabase(tables).catch(() => {});
}

const querySchema = z.object({
  op: z.literal("query"),
  spec: z.object({
    table: z.string().min(1).max(64),
    action: z.enum(["select", "insert", "update", "upsert", "delete"]),
    columns: z.string().max(1000).optional(),
    payload: z.union([z.record(z.string(), z.unknown()), z.array(z.record(z.string(), z.unknown()))]).optional(),
    onConflict: z.string().max(120).optional(),
    filters: z.array(z.any()).max(40).optional(),
    orders: z.array(z.object({ col: z.string().min(1).max(64), ascending: z.boolean() })).max(10).optional(),
    limit: z.number().int().min(1).max(2000).optional(),
    range: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
    count: z.literal("exact").optional(),
    head: z.boolean().optional(),
    single: z.boolean().optional(),
    maybeSingle: z.boolean().optional(),
    returning: z.boolean().optional(),
  }),
});

const rpcSchema = z.object({
  op: z.literal("rpc"),
  fn: z.string().min(1).max(80),
  args: z.record(z.string(), z.unknown()).optional(),
});

const signUpSchema = z.object({
  op: z.literal("auth_signup"),
  email: z.string().email().max(320),
  password: z.string().min(6).max(128),
  name: z.string().max(120).optional(),
  phone: z.string().max(40).optional(),
});

const signInSchema = z.object({
  op: z.literal("auth_signin"),
  email: z.string().email().max(320),
  password: z.string().min(1).max(128),
});

const updatePwSchema = z.object({
  op: z.literal("auth_update_password"),
  password: z.string().min(6).max(128),
});

const authMeSchema = z.object({
  op: z.literal("auth_me"),
});

const authSignOutSchema = z.object({
  op: z.literal("auth_signout"),
});

const storageUploadSchema = z.object({
  op: z.literal("storage_upload"),
  bucket: z.string().min(1).max(80),
  path: z.string().min(1).max(320),
  base64: z.string().min(1),
  contentType: z.string().min(1).max(120),
});

const googleSignInSchema = z.object({
  op: z.literal("auth_google"),
  id_token: z.string().min(40).max(8192),
});

const requestSchema = z.discriminatedUnion("op", [
  querySchema,
  rpcSchema,
  signUpSchema,
  signInSchema,
  googleSignInSchema,
  updatePwSchema,
  authMeSchema,
  authSignOutSchema,
  storageUploadSchema,
]);

function extractToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader.startsWith("Bearer ")) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  return parseSessionCookie(request.headers.get("cookie"));
}

function resolveActor(request: Request): { actor: AuthActor; token: string | null; expiresAt?: number } {
  const token = extractToken(request);
  if (!token) {
    return {
      actor: { authenticated: false, isAdmin: false, userId: null, email: null },
      token: null,
    };
  }
  const verified = verifyAnyBearerToken(token);
  if (!verified.valid || !verified.userId || !verified.email) {
    return {
      actor: { authenticated: false, isAdmin: false, userId: null, email: null },
      token: null,
    };
  }
  return {
    actor: {
      authenticated: true,
      isAdmin: verified.isAdmin,
      userId: verified.userId,
      email: verified.email,
    },
    token,
    expiresAt: verified.expiresAt,
  };
}

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

const AUTH_WINDOW_MS = 5 * 60_000;
const AUTH_MAX_ATTEMPTS = 25;
const authRateMap = new Map<string, number[]>();

function isAuthRateLimited(request: Request, action: string): boolean {
  const ip =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  const key = `${action}:${ip}`;
  const now = Date.now();
  const recent = (authRateMap.get(key) ?? []).filter((t) => now - t < AUTH_WINDOW_MS);
  if (recent.length >= AUTH_MAX_ATTEMPTS) {
    authRateMap.set(key, recent);
    return true;
  }
  recent.push(now);
  authRateMap.set(key, recent);
  return false;
}

export const Route = createFileRoute("/api/db")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const raw = await request.json();
          const parsed = requestSchema.safeParse(raw);
          if (!parsed.success) {
            return jsonResponse(
              { data: null, error: { message: "Invalid database request" }, count: null },
              400,
            );
          }

          const { actor, token, expiresAt } = resolveActor(request);
          const body = parsed.data;

          if (body.op === "auth_me") {
            if (!actor.authenticated || !actor.userId || !actor.email || !token) {
              return jsonResponse({ data: { session: null, user: null }, error: null });
            }
            const prof = getTableRows("profiles").find((p) => p.id === actor.userId);
            const name = String(prof?.full_name || prof?.name || actor.email.split("@")[0] || "User");
            return jsonResponse({
              data: {
                user: {
                  id: actor.userId,
                  email: actor.email,
                  role: actor.isAdmin ? "admin" : "customer",
                  user_metadata: { full_name: name },
                },
                session: {
                  access_token: token,
                  expires_at: Math.floor((expiresAt ?? Date.now() + 3600_000) / 1000),
                },
              },
              error: null,
            });
          }

          if (body.op === "auth_signout") {
            return jsonResponse(
              { data: { ok: true }, error: null },
              200,
              { "Set-Cookie": buildSessionCookieHeader(null) },
            );
          }

          if (body.op === "auth_signup") {
            if (isAuthRateLimited(request, "signup")) {
              return jsonResponse(
                { data: null, error: { message: "অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।" } },
                429,
              );
            }
            const res = authSignUp({
              email: body.email,
              password: body.password,
              name: body.name,
              phone: body.phone,
            });
            if (!res.ok || !res.user || !res.session) {
              return jsonResponse({ data: null, error: { message: res.error ?? "Signup failed" } }, 400);
            }
            await flushSupabaseIfVercel();
            return jsonResponse(
              {
                data: {
                  user: {
                    id: res.user.id,
                    email: res.user.email,
                    role: res.user.role,
                    user_metadata: { full_name: res.user.name },
                  },
                  session: res.session,
                },
                error: null,
              },
              200,
              { "Set-Cookie": buildSessionCookieHeader(res.session.access_token) },
            );
          }

          if (body.op === "auth_signin") {
            if (isAuthRateLimited(request, "signin")) {
              return jsonResponse(
                { data: null, error: { message: "অনেকবার ভুল লগইন চেষ্টা করা হয়েছে। ৫ মিনিট পর আবার চেষ্টা করুন।" } },
                429,
              );
            }
            const res = authSignIn({ email: body.email, password: body.password });
            if (!res.ok || !res.user || !res.session) {
              return jsonResponse(
                { data: null, error: { message: res.error ?? "Invalid login credentials" } },
                401,
              );
            }
            return jsonResponse(
              {
                data: {
                  user: {
                    id: res.user.id,
                    email: res.user.email,
                    role: res.user.role,
                    user_metadata: { full_name: res.user.name },
                  },
                  session: res.session,
                },
                error: null,
              },
              200,
              { "Set-Cookie": buildSessionCookieHeader(res.session.access_token) },
            );
          }

          if (body.op === "auth_google") {
            if (isAuthRateLimited(request, "google")) {
              return jsonResponse(
                { data: null, error: { message: "অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।" } },
                429,
              );
            }
            const verified = await verifyFirebaseGoogleIdToken(body.id_token);
            if (!verified.ok) {
              return jsonResponse(
                { data: null, error: { message: verified.error } },
                401,
              );
            }
            const res = authGoogleSignIn({
              email: verified.user.email,
              name: verified.user.name,
              avatar_url: verified.user.picture,
              google_uid: verified.user.uid,
            });
            if (!res.ok || !res.user || !res.session) {
              return jsonResponse(
                { data: null, error: { message: res.error ?? "Google sign-in failed" } },
                400,
              );
            }
            await flushSupabaseIfVercel();
            return jsonResponse(
              {
                data: {
                  isNewUser: Boolean(res.isNewUser),
                  user: {
                    id: res.user.id,
                    email: res.user.email,
                    role: res.user.role,
                    user_metadata: {
                      full_name: res.user.name,
                      avatar_url: res.user.avatar_url ?? null,
                    },
                  },
                  session: res.session,
                },
                error: null,
              },
              200,
              { "Set-Cookie": buildSessionCookieHeader(res.session.access_token) },
            );
          }

          if (body.op === "auth_update_password") {
            if (!actor.authenticated || !actor.email) {
              return jsonResponse({ data: null, error: { message: "Sign-in required" } }, 401);
            }
            const res = authUpdatePassword(actor.email, body.password);
            if (!res.ok) {
              return jsonResponse({ data: null, error: { message: res.error ?? "Password update failed" } }, 400);
            }
            await flushSupabaseIfVercel();
            return jsonResponse({ data: { ok: true }, error: null });
          }

          if (body.op === "storage_upload") {
            if (!actor.authenticated || !actor.userId) {
              return jsonResponse({ data: null, error: { message: "Authentication required for file upload" } }, 401);
            }
            const cleanBucket = body.bucket.trim().toLowerCase();
            const cleanPath = body.path.trim().replace(/^\/+/, "");
            if (cleanPath.includes("..") || cleanPath.includes("\\") || cleanPath.includes("\0")) {
              return jsonResponse({ data: null, error: { message: "Invalid upload path" } }, 400);
            }
            const customerBuckets = new Set(["user-uploads", "support-attachments", "payment-proofs"]);
            const isCustomerNamespace =
              customerBuckets.has(cleanBucket) ||
              cleanPath.startsWith("user-uploads/") ||
              cleanPath.startsWith("support-attachments/");
            if (!actor.isAdmin && !isCustomerNamespace) {
              return jsonResponse(
                { data: null, error: { message: "Forbidden: admin privileges required for catalog uploads" } },
                403,
              );
            }
            const scopedPath =
              !actor.isAdmin && !cleanPath.startsWith(`${actor.userId}/`)
                ? `${actor.userId}/${cleanPath.replace(/^(user-uploads|support-attachments)\//, "")}`
                : cleanPath;
            const buffer = Buffer.from(body.base64, "base64");
            const targetBucket = actor.isAdmin
              ? body.bucket
              : customerBuckets.has(cleanBucket)
                ? body.bucket
                : "user-uploads";
            const maxBytes = actor.isAdmin ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
            if (buffer.length > maxBytes) {
              return jsonResponse({ data: null, error: { message: "File exceeds size limit" } }, 413);
            }
            const supaCfg = getActivePrimarySupabaseConfig();
            const detectedImg = detectImageMagicBytes(buffer);
            if (supaCfg && detectedImg.valid && detectedImg.mime) {
              const supaUp = await uploadImageToSupabaseStorage(
                supaCfg,
                targetBucket,
                scopedPath,
                buffer,
                detectedImg.mime,
              );
              if (supaUp.ok && supaUp.publicUrl) {
                return jsonResponse({
                  data: {
                    path: scopedPath,
                    publicUrl: supaUp.publicUrl,
                    folder: targetBucket,
                    sizeBytes: buffer.length,
                  },
                  error: null,
                });
              }
            }
            const uploaded = await storeImageInFirebaseStorageServer({
              bucketName: targetBucket,
              filePath: scopedPath,
              buffer,
              contentType: body.contentType,
              maxBytes,
            });
            if (!uploaded.ok) {
              return jsonResponse({ data: null, error: { message: uploaded.error ?? "Storage upload failed" } }, 400);
            }
            return jsonResponse({
              data: {
                path: uploaded.storagePath,
                publicUrl: uploaded.downloadUrl,
                folder: uploaded.folder,
                sizeBytes: uploaded.sizeBytes,
              },
              error: null,
            });
          }

          if (body.op === "rpc") {
            if (body.fn === "approve_queued_image") {
              const res = await approveQueuedProductImageServer(
                String(body.args?.queue_id ?? ""),
                actor,
              );
              if (!res.error) await flushSupabaseIfVercel();
              return jsonResponse(res, res.error ? 400 : 200);
            }
            const res = executeDbRpc(body.fn, body.args ?? {}, actor);
            if (!res.error) await flushSupabaseIfVercel();
            return jsonResponse(res, res.error ? 400 : 200);
          }

          const res = executeDbQuery(body.spec as DbQuerySpec, actor);
          if (!res.error && body.spec.action !== "select") {
            await flushSupabaseIfVercel([body.spec.table]);
          }
          const status = res.error ? (res.error.code === "42501" ? 403 : 400) : 200;
          return jsonResponse(res, status);
        } catch (err) {
          console.error("[/api/db] error:", err);
          return jsonResponse(
            { data: null, error: { message: "Internal database error" }, count: null },
            500,
          );
        }
      },
    },
  },
});
