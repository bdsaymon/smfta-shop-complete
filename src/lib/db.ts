import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  updatePassword as firebaseUpdatePassword,
} from "firebase/auth";
import {
  auth as firebaseAuth,
  signInWithGooglePopup,
  uploadBytesToFirebaseStorage,
} from "@/lib/firebase";
import { apiUrl, isStaticHostingMissingApiRuntime } from "@/lib/api-url";

export interface User {
  id: string;
  email?: string;
  aud: string;
  role?: string;
  app_metadata: Record<string, any>;
  user_metadata: Record<string, any>;
  created_at: string;
}

export interface Session {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  expires_at?: number;
  user: User;
}

type QueryResult<T = any> = {
  data: T;
  error: { message: string; code?: string } | null;
  count: number | null;
};

type AuthListener = (event: string, session: Session | null) => void;

// Held strictly in JS/React memory (never persisted to localStorage or sessionStorage).
let activeAuthToken: string | null = null;
let activeAuthSession: Session | null = null;
const authListeners = new Set<AuthListener>();
const uploadedStorageUrls = new Map<string, string>();

/**
 * Read-only cache strictly limited to public catalog, categories, and website content
 * for Offline Mode viewing. Orders, payments, and wallet balances are NEVER cached as authoritative offline mutations.
 */
const OFFLINE_READ_ONLY_TABLES = new Set([
  "products",
  "categories",
  "product_variants",
  "product_images",
  "sliders",
  "offers",
  "offer_types",
  "notices",
  "notice_board",
  "app_config",
  "app_settings",
  "site_settings",
  "branding",
  "trust_items",
  "faqs",
  "social_links",
  "support_links",
  "content_pages",
  "payment_methods",
  "payment_gateways",
]);

const offlinePublicReadCache = new Map<string, { data: any; count: number | null; ts: number }>();

const FINANCIAL_AND_WRITE_RPCS = new Set([
  "create_user_order",
  "create_wallet_topup",
  "pay_order_with_wallet",
  "approve_wallet_topup",
  "try_credit_wallet_topup",
  "partner_wallet_debit",
  "adjust_admin_inventory_stock",
  "decrement_product_stock",
  "enqueue_external_product_image",
  "approve_queued_image",
  "reject_queued_image",
]);

export function isClientOffline(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  if ((window as any).__SMFTA_FORCE_OFFLINE__ === true) return true;
  return navigator.onLine === false;
}

export const OFFLINE_FINANCIAL_GUARD_MESSAGE =
  "অফলাইন মোডে অর্ডার, পেমেন্ট বা ওয়ালেট লেনদেন সম্পন্ন করা যাবে না। সার্ভার কনফার্মেশন ছাড়া কোনো আর্থিক অপারেশন অনুমোদিত নয়। ইন্টারনেট সংযোগ নিশ্চিত করে আবার চেষ্টা করুন।";

const localEvents = typeof EventTarget !== "undefined" ? new EventTarget() : null;
const broadcastChannel =
  typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("jineshop-db-sync") : null;

if (broadcastChannel && localEvents) {
  broadcastChannel.onmessage = (ev) => {
    const table = typeof ev.data?.table === "string" ? ev.data.table : "*";
    localEvents.dispatchEvent(new CustomEvent("db-change", { detail: { table } }));
  };
}

export function broadcastDbChange(table: string): void {
  if (localEvents) {
    localEvents.dispatchEvent(new CustomEvent("db-change", { detail: { table } }));
  }
  try {
    broadcastChannel?.postMessage({ table, ts: Date.now() });
  } catch {
    // ignore closed channel
  }
}

export function getDbAuthToken(): string | null {
  return activeAuthToken;
}

export function setDbAuthSession(session: Session | null): void {
  activeAuthSession = session;
  activeAuthToken = session?.access_token ?? null;
  for (const fn of authListeners) {
    try {
      fn(session ? "SIGNED_IN" : "SIGNED_OUT", session);
    } catch {
      // ignore listener errors
    }
  }
}

export function setDbAuthToken(token: string | null): void {
  activeAuthToken = token;
  if (!token) {
    activeAuthSession = null;
  }
}

async function callServerDb(body: Record<string, unknown>, signal?: AbortSignal): Promise<any> {
  // Server-side (SSR) path executes via TanStack server function (zero client bundle bleed).
  if (typeof window === "undefined") {
    if (body.op === "query" || body.op === "rpc") {
      const { ssrDbCall } = await import("@/lib/db-ssr.functions");
      return ssrDbCall({ data: body as any });
    }
    return { data: null, error: { message: "SSR auth call not supported" }, count: null };
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (activeAuthToken) {
    headers["Authorization"] = `Bearer ${activeAuthToken}`;
  }
  const resp = await fetch(apiUrl("/api/db"), {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(body),
    signal,
  });
  const contentType = resp.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    const hint = isStaticHostingMissingApiRuntime()
      ? "Static Firebase Hosting requires VITE_API_BASE_URL pointing to the SMFTA SHOP server runtime."
      : `Unexpected non-JSON response (HTTP ${resp.status})`;
    return { data: null, error: { message: hint }, count: null };
  }
  const json = await resp.json().catch(() => ({
    data: null,
    error: { message: `Server returned HTTP ${resp.status}` },
    count: null,
  }));
  return json;
}

class QueryBuilder<T = any> implements PromiseLike<QueryResult<T>> {
  private spec: Record<string, any>;
  private signal?: AbortSignal;

  constructor(table: string) {
    this.spec = {
      table,
      action: "select",
      columns: "*",
      filters: [],
      orders: [],
    };
  }

  select(columns = "*", opts?: { count?: "exact" | "planned" | "estimated"; head?: boolean }) {
    if (this.spec.action === "select") {
      this.spec.columns = columns;
    } else {
      this.spec.columns = columns;
      this.spec.returning = true;
    }
    if (opts?.count) this.spec.count = "exact";
    if (opts?.head) this.spec.head = true;
    return this;
  }

  insert(payload: Record<string, unknown> | Record<string, unknown>[]) {
    this.spec.action = "insert";
    this.spec.payload = payload;
    return this;
  }

  update(payload: Record<string, unknown>) {
    this.spec.action = "update";
    this.spec.payload = payload;
    return this;
  }

  upsert(
    payload: Record<string, unknown> | Record<string, unknown>[],
    opts?: { onConflict?: string },
  ) {
    this.spec.action = "upsert";
    this.spec.payload = payload;
    if (opts?.onConflict) this.spec.onConflict = opts.onConflict;
    return this;
  }

  delete() {
    this.spec.action = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.spec.filters.push({ op: "eq", col, val });
    return this;
  }

  neq(col: string, val: unknown) {
    this.spec.filters.push({ op: "neq", col, val });
    return this;
  }

  gt(col: string, val: unknown) {
    this.spec.filters.push({ op: "gt", col, val });
    return this;
  }

  gte(col: string, val: unknown) {
    this.spec.filters.push({ op: "gte", col, val });
    return this;
  }

  lt(col: string, val: unknown) {
    this.spec.filters.push({ op: "lt", col, val });
    return this;
  }

  lte(col: string, val: unknown) {
    this.spec.filters.push({ op: "lte", col, val });
    return this;
  }

  like(col: string, val: string) {
    this.spec.filters.push({ op: "like", col, val });
    return this;
  }

  ilike(col: string, val: string) {
    this.spec.filters.push({ op: "ilike", col, val });
    return this;
  }

  in(col: string, val: unknown[]) {
    this.spec.filters.push({ op: "in", col, val });
    return this;
  }

  is(col: string, val: unknown) {
    this.spec.filters.push({ op: "is", col, val });
    return this;
  }

  not(col: string, operator: string, val: unknown) {
    this.spec.filters.push({ op: "not", col, operator, val });
    return this;
  }

  or(expr: string) {
    this.spec.filters.push({ op: "or", expr });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.spec.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.spec.limit = n;
    return this;
  }

  range(from: number, to: number) {
    this.spec.range = [from, to];
    return this;
  }

  single() {
    this.spec.single = true;
    return this;
  }

  maybeSingle() {
    this.spec.maybeSingle = true;
    return this;
  }

  abortSignal(signal: AbortSignal) {
    this.signal = signal;
    return this;
  }

  private async execute(): Promise<QueryResult<T>> {
    const table = String(this.spec.table || "");
    const isRead = this.spec.action === "select";
    const cacheKey = isRead ? JSON.stringify(this.spec) : "";

    // Strict Offline Mode Guard: Never allow orders, payments, wallet transactions, or mutations when offline
    if (isClientOffline()) {
      if (!isRead) {
        return {
          data: null as T,
          error: {
            message: OFFLINE_FINANCIAL_GUARD_MESSAGE,
            code: "OFFLINE_MUTATION_BLOCKED",
          },
          count: null,
        };
      }
      if (OFFLINE_READ_ONLY_TABLES.has(table) && offlinePublicReadCache.has(cacheKey)) {
        const cached = offlinePublicReadCache.get(cacheKey)!;
        return {
          data: cached.data as T,
          error: null,
          count: cached.count,
        };
      }
    }

    try {
      const res = await callServerDb({ op: "query", spec: this.spec }, this.signal);
      if (!res?.error && !isRead) {
        broadcastDbChange(table);
      }
      if (!res?.error && isRead && OFFLINE_READ_ONLY_TABLES.has(table)) {
        offlinePublicReadCache.set(cacheKey, {
          data: res?.data ?? null,
          count: res?.count ?? null,
          ts: Date.now(),
        });
      }
      return {
        data: (res?.data ?? null) as T,
        error: res?.error ?? null,
        count: res?.count ?? null,
      };
    } catch (err) {
      if (isRead && OFFLINE_READ_ONLY_TABLES.has(table) && offlinePublicReadCache.has(cacheKey)) {
        const cached = offlinePublicReadCache.get(cacheKey)!;
        return {
          data: cached.data as T,
          error: null,
          count: cached.count,
        };
      }
      return {
        data: null as T,
        error: {
          message: !isRead
            ? OFFLINE_FINANCIAL_GUARD_MESSAGE
            : err instanceof Error
              ? err.message
              : "Network error",
        },
        count: null,
      };
    }
  }

  then<TResult1 = QueryResult<T>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<T>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

type ChannelSub = { table?: string; cb: (payload: any) => void };

class RealtimeChannel {
  private subs: ChannelSub[] = [];
  private listener: ((ev: Event) => void) | null = null;

  on(_event: string, filter: { table?: string }, cb: (payload: any) => void) {
    this.subs.push({ table: filter?.table, cb });
    return this;
  }

  subscribe() {
    if (localEvents && !this.listener) {
      this.listener = (ev: Event) => {
        const changedTable = (ev as CustomEvent<{ table?: string }>).detail?.table;
        for (const sub of this.subs) {
          if (!sub.table || sub.table === "*" || sub.table === changedTable) {
            try {
              sub.cb({ table: changedTable, eventType: "*" });
            } catch {
              // ignore callback errors
            }
          }
        }
      };
      localEvents.addEventListener("db-change", this.listener);
    }
    return this;
  }

  unsubscribe() {
    if (localEvents && this.listener) {
      localEvents.removeEventListener("db-change", this.listener);
      this.listener = null;
    }
  }
}

function buildSessionObj(user: any, accessToken: string, expiresAtSec: number): Session {
  const userObj: User = {
    id: user.id,
    email: user.email,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: user.user_metadata ?? {},
    created_at: new Date().toISOString(),
  };
  return {
    access_token: accessToken,
    refresh_token: "",
    token_type: "bearer",
    expires_in: 43200,
    expires_at: expiresAtSec,
    user: userObj,
  };
}

async function blobToBase64(file: Blob): Promise<string> {
  const arrayBuf = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return typeof btoa !== "undefined" ? btoa(binary) : Buffer.from(arrayBuf).toString("base64");
}

export const supabase = {
  from(table: string) {
    return new QueryBuilder(table);
  },

  async rpc(fn: string, args: Record<string, unknown> = {}) {
    if (isClientOffline() && FINANCIAL_AND_WRITE_RPCS.has(fn)) {
      return {
        data: null,
        error: {
          message: OFFLINE_FINANCIAL_GUARD_MESSAGE,
          code: "OFFLINE_FINANCIAL_OPERATION_BLOCKED",
        },
      };
    }
    try {
      const res = await callServerDb({ op: "rpc", fn, args });
      if (!res?.error) {
        broadcastDbChange("*");
      }
      return { data: res?.data ?? null, error: res?.error ?? null };
    } catch (err) {
      return {
        data: null,
        error: {
          message: FINANCIAL_AND_WRITE_RPCS.has(fn)
            ? OFFLINE_FINANCIAL_GUARD_MESSAGE
            : err instanceof Error
              ? err.message
              : "RPC failed",
        },
      };
    }
  },

  channel(_name: string) {
    return new RealtimeChannel();
  },

  removeChannel(ch: any) {
    if (ch && typeof ch.unsubscribe === "function") {
      ch.unsubscribe();
    }
  },

  storage: {
    from(bucket: string) {
      return {
        async upload(path: string, file: File | Blob, opts?: { contentType?: string; upsert?: boolean }) {
          if (isClientOffline()) {
            return { data: null, error: { message: "অফলাইন মোডে ফাইল আপলোড করা যাবে না।" } };
          }
          try {
            const contentType = opts?.contentType || file.type || "image/webp";
            // 1. Upload via server-verified Firebase Storage pipeline (never persists Base64 data URLs)
            const base64 = await blobToBase64(file);
            const serverRes = await callServerDb({
              op: "storage_upload",
              bucket,
              path,
              base64,
              contentType,
            });
            if (!serverRes?.error && serverRes?.data?.publicUrl) {
              const finalUrl = String(serverRes.data.publicUrl);
              uploadedStorageUrls.set(`${bucket}:${path}`, finalUrl);
              uploadedStorageUrls.set(path, finalUrl);
              return {
                data: {
                  path: serverRes.data.path || path,
                  publicUrl: finalUrl,
                },
                error: null,
              };
            }

            // 2. Direct Firebase Storage Web SDK upload fallback
            const uploaded = await uploadBytesToFirebaseStorage({
              bucketName: bucket,
              path,
              data: file,
              contentType,
            });
            uploadedStorageUrls.set(`${bucket}:${path}`, uploaded.downloadUrl);
            uploadedStorageUrls.set(path, uploaded.downloadUrl);
            return {
              data: {
                path: uploaded.storagePath,
                publicUrl: uploaded.downloadUrl,
              },
              error: null,
            };
          } catch (err) {
            return {
              data: null,
              error: { message: err instanceof Error ? err.message : "Firebase Storage upload failed" },
            };
          }
        },
        getPublicUrl(path: string) {
          const resolved =
            uploadedStorageUrls.get(`${bucket}:${path}`) ??
            uploadedStorageUrls.get(path) ??
            (path.startsWith("http") || path.startsWith("/") ? path : `/firebase-storage/${bucket}/${path}`);
          return { data: { publicUrl: resolved } };
        },
        async createSignedUrl(path: string, _expiresIn?: number) {
          const resolved =
            uploadedStorageUrls.get(`${bucket}:${path}`) ??
            uploadedStorageUrls.get(path) ??
            (path.startsWith("http") || path.startsWith("/") ? path : `/firebase-storage/${bucket}/${path}`);
          return { data: { signedUrl: resolved }, error: null };
        },
        async remove(paths: string[]) {
          for (const p of paths) {
            uploadedStorageUrls.delete(`${bucket}:${p}`);
            uploadedStorageUrls.delete(p);
          }
          return { data: [], error: null };
        },
      };
    },
  },

  auth: {
    async getSession() {
      if (activeAuthSession) {
        return { data: { session: activeAuthSession }, error: null };
      }
      if (typeof window !== "undefined") {
        try {
          const res = await callServerDb({ op: "auth_me" });
          if (res?.data?.user && res?.data?.session) {
            const sess = buildSessionObj(
              res.data.user,
              res.data.session.access_token,
              res.data.session.expires_at,
            );
            setDbAuthSession(sess);
            return { data: { session: sess }, error: null };
          }
        } catch {
          // ignore offline/unauthenticated check
        }
      }
      return { data: { session: null }, error: null };
    },
    async getUser() {
      if (!activeAuthSession && typeof window !== "undefined") {
        await supabase.auth.getSession();
      }
      return { data: { user: activeAuthSession?.user ?? null }, error: null };
    },
    onAuthStateChange(cb: AuthListener) {
      authListeners.add(cb);
      return {
        data: {
          subscription: {
            unsubscribe() {
              authListeners.delete(cb);
            },
          },
        },
      };
    },
    async signUp(input: {
      email: string;
      password: string;
      options?: { data?: { full_name?: string; phone?: string } };
    }) {
      // Also register in Firebase Authentication when online
      if (typeof window !== "undefined") {
        try {
          const cred = await createUserWithEmailAndPassword(firebaseAuth, input.email, input.password);
          if (cred.user) {
            void sendEmailVerification(cred.user).catch(() => {});
          }
        } catch {
          // Proceed with server-verified registration if Firebase Auth email-password provider is already registered
        }
      }
      const res = await callServerDb({
        op: "auth_signup",
        email: input.email,
        password: input.password,
        name: input.options?.data?.full_name,
        phone: input.options?.data?.phone,
      });
      if (res?.error) {
        return { data: { user: null, session: null }, error: res.error };
      }
      const sess = buildSessionObj(
        res.data.user,
        res.data.session.access_token,
        res.data.session.expires_at,
      );
      setDbAuthSession(sess);
      broadcastDbChange("profiles");
      return { data: { user: sess.user, session: sess }, error: null };
    },
    async signInWithPassword(input: { email: string; password: string }) {
      if (typeof window !== "undefined") {
        try {
          await signInWithEmailAndPassword(firebaseAuth, input.email, input.password);
        } catch {
          // Continue with server-verified session check
        }
      }
      const res = await callServerDb({
        op: "auth_signin",
        email: input.email,
        password: input.password,
      });
      if (res?.error) {
        return { data: { user: null, session: null }, error: res.error };
      }
      const sess = buildSessionObj(
        res.data.user,
        res.data.session.access_token,
        res.data.session.expires_at,
      );
      setDbAuthSession(sess);
      return { data: { user: sess.user, session: sess }, error: null };
    },
    async signInWithGoogle() {
      if (typeof window === "undefined") {
        return {
          data: { user: null, session: null },
          error: { message: "Google sign-in must be triggered in the browser." },
        };
      }
      try {
        const cred = await signInWithGooglePopup();
        const fbUser = cred.user;
        const idToken = await fbUser.getIdToken(true);
        if (!idToken) {
          return {
            data: { user: null, session: null },
            error: { message: "Google সেশন টোকেন যাচাই করা যায়নি। আবার চেষ্টা করুন।" },
          };
        }

        const res = await callServerDb({
          op: "auth_google",
          id_token: idToken,
        });
        if (res?.error) {
          return { data: { user: null, session: null }, error: res.error };
        }
        const sess = buildSessionObj(
          res.data.user,
          res.data.session.access_token,
          res.data.session.expires_at,
        );
        setDbAuthSession(sess);
        broadcastDbChange("profiles");
        return {
          data: { user: sess.user, session: sess, isNewUser: Boolean(res?.data?.isNewUser) },
          error: null,
        };
      } catch (err: any) {
        const code = String(err?.code || "");
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
          return {
            data: { user: null, session: null },
            error: { message: "Google লগইন পপআপ বন্ধ করা হয়েছে। আবার চেষ্টা করুন।", code },
          };
        }
        if (code === "auth/popup-blocked") {
          return {
            data: { user: null, session: null },
            error: {
              message: "ব্রাউজার Google পপআপ ব্লক করেছে। পপআপ অনুমতি দিয়ে আবার চেষ্টা করুন।",
              code,
            },
          };
        }
        if (code === "auth/unauthorized-domain") {
          return {
            data: { user: null, session: null },
            error: {
              message:
                "এই ডোমেইনটি Firebase Console → Authentication → Authorized domains-এ যোগ করা নেই।",
              code,
            },
          };
        }
        if (code === "auth/operation-not-allowed") {
          return {
            data: { user: null, session: null },
            error: {
              message:
                "Firebase Console → Authentication → Sign-in method থেকে Google provider চালু করতে হবে।",
              code,
            },
          };
        }
        return {
          data: { user: null, session: null },
          error: {
            message: err instanceof Error ? err.message : "Google দিয়ে লগইন করা যায়নি।",
            code,
          },
        };
      }
    },
    async signInWithOAuth(opts: { provider: string }) {
      if (opts?.provider === "google") {
        return supabase.auth.signInWithGoogle();
      }
      return {
        data: { user: null, session: null },
        error: { message: `Unsupported OAuth provider: ${opts?.provider}` },
      };
    },
    async signOut() {
      setDbAuthSession(null);
      if (typeof window !== "undefined") {
        await firebaseSignOut(firebaseAuth).catch(() => {});
        await callServerDb({ op: "auth_signout" }).catch(() => {});
      }
      return { error: null };
    },
    async resetPasswordForEmail(email: string, _opts?: unknown) {
      if (typeof window !== "undefined") {
        try {
          await sendPasswordResetEmail(firebaseAuth, email);
        } catch {
          // Handled gracefully
        }
      }
      return { data: { sent: true }, error: null };
    },
    async updateUser(input: { password?: string }) {
      if (!input.password) return { data: { user: activeAuthSession?.user ?? null }, error: null };
      if (typeof window !== "undefined" && firebaseAuth.currentUser) {
        await firebaseUpdatePassword(firebaseAuth.currentUser, input.password).catch(() => {});
      }
      const res = await callServerDb({
        op: "auth_update_password",
        password: input.password,
      });
      return { data: res?.data ?? null, error: res?.error ?? null };
    },
  },
} as any;
