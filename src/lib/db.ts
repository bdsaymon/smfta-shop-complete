import type { Session, User } from "@supabase/supabase-js";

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
  const resp = await fetch("/api/db", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal,
  });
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
    try {
      const res = await callServerDb({ op: "query", spec: this.spec }, this.signal);
      if (!res?.error && this.spec.action !== "select") {
        broadcastDbChange(this.spec.table);
      }
      return {
        data: (res?.data ?? null) as T,
        error: res?.error ?? null,
        count: res?.count ?? null,
      };
    } catch (err) {
      return {
        data: null as T,
        error: { message: err instanceof Error ? err.message : "Network error" },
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
  } as User;
  return {
    access_token: accessToken,
    refresh_token: "",
    token_type: "bearer",
    expires_in: 43200,
    expires_at: expiresAtSec,
    user: userObj,
  } as Session;
}

export const supabase = {
  from(table: string) {
    return new QueryBuilder(table);
  },

  async rpc(fn: string, args: Record<string, unknown> = {}) {
    try {
      const res = await callServerDb({ op: "rpc", fn, args });
      if (!res?.error) {
        broadcastDbChange("*");
      }
      return { data: res?.data ?? null, error: res?.error ?? null };
    } catch (err) {
      return { data: null, error: { message: err instanceof Error ? err.message : "RPC failed" } };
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
    from(_bucket: string) {
      return {
        async upload(path: string, file: File | Blob) {
          if (typeof FileReader !== "undefined" && file) {
            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result ?? ""));
              reader.onerror = () => reject(new Error("Upload read failed"));
              reader.readAsDataURL(file);
            });
            uploadedStorageUrls.set(path, dataUrl);
            return { data: { path, publicUrl: dataUrl }, error: null };
          }
          return { data: { path }, error: null };
        },
        getPublicUrl(path: string) {
          return { data: { publicUrl: uploadedStorageUrls.get(path) ?? path } };
        },
        async createSignedUrl(path: string, _expiresIn?: number) {
          return { data: { signedUrl: uploadedStorageUrls.get(path) ?? path }, error: null };
        },
        async remove(paths: string[]) {
          for (const p of paths) uploadedStorageUrls.delete(p);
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
    async signOut() {
      setDbAuthSession(null);
      if (typeof window !== "undefined") {
        await callServerDb({ op: "auth_signout" }).catch(() => {});
      }
      return { error: null };
    },
    async resetPasswordForEmail(_email: string, _opts?: unknown) {
      return { data: {}, error: null };
    },
    async updateUser(input: { password?: string }) {
      if (!input.password) return { data: { user: activeAuthSession?.user ?? null }, error: null };
      const res = await callServerDb({
        op: "auth_update_password",
        password: input.password,
      });
      return { data: res?.data ?? null, error: res?.error ?? null };
    },
  },
} as any;
