import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { JINESHOP_CATEGORIES, JINESHOP_PRODUCTS } from "@/lib/jineshop-catalog";
import {
  hashPasswordScrypt,
  isApprovedAdminEmail,
  signUserBearerToken,
  verifyPasswordScrypt,
  type StoredScryptHash,
} from "@/lib/admin-session.server";

export type DbRow = Record<string, any>;

export type AuthActor = {
  authenticated: boolean;
  isAdmin: boolean;
  userId: string | null;
  email: string | null;
};

export type QueryFilter =
  | { op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "like" | "ilike"; col: string; val: unknown }
  | { op: "in"; col: string; val: unknown[] }
  | { op: "is"; col: string; val: unknown }
  | { op: "not"; col: string; operator: string; val: unknown }
  | { op: "or"; expr: string };

export type DbQuerySpec = {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete";
  columns?: string;
  payload?: DbRow | DbRow[];
  onConflict?: string;
  filters?: QueryFilter[];
  orders?: { col: string; ascending: boolean }[];
  limit?: number;
  range?: [number, number];
  count?: "exact";
  head?: boolean;
  single?: boolean;
  maybeSingle?: boolean;
  returning?: boolean;
};

type DbStore = {
  version: number;
  tables: Record<string, DbRow[]>;
  authUsers: Record<
    string,
    {
      id: string;
      email: string;
      name: string;
      phone: string | null;
      passwordHash: StoredScryptHash;
      role: "admin" | "customer";
      created_at: string;
    }
  >;
};

const SAFE_TABLE_RE = /^[a-z][a-z0-9_]{0,63}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

const PUBLIC_READ_TABLES = new Set([
  "products",
  "categories",
  "sliders",
  "offers",
  "offer_types",
  "app_config",
  "notices",
  "payment_methods",
  "payment_gateways",
  "support_links",
  "social_links",
  "content_pages",
  "coupons",
  "site_settings",
  "branding",
  "trust_items",
  "faqs",
  "redeem_codes",
]);

const CUSTOMER_OWNED_TABLES: Record<
  string,
  { ownerCol: string; canInsert: boolean; safeUpdateCols?: string[] }
> = {
  profiles: {
    ownerCol: "id",
    canInsert: false,
    safeUpdateCols: ["name", "full_name", "phone", "avatar_url"],
  },
  orders: { ownerCol: "user_id", canInsert: true },
  wallet_topups: { ownerCol: "user_id", canInsert: true },
  wallet_refunds: { ownerCol: "user_id", canInsert: true },
  wallet_transactions: { ownerCol: "user_id", canInsert: false },
  notifications: { ownerCol: "user_id", canInsert: false, safeUpdateCols: ["read"] },
  support_tickets: { ownerCol: "user_id", canInsert: true },
  referrals: { ownerCol: "referrer_id", canInsert: false },
  payment_verification_logs: { ownerCol: "user_id", canInsert: true },
  user_roles: { ownerCol: "user_id", canInsert: false },
  admin_access: { ownerCol: "user_id", canInsert: false },
};

const DATA_DIR = path.resolve(process.cwd(), ".data");
const DB_FILE = path.resolve(DATA_DIR, "jineshop-db.json");

function assertSafeDbPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Invalid database path");
  }
  return resolved;
}

function assertSafeTable(table: string): string {
  const clean = String(table || "").trim();
  if (!SAFE_TABLE_RE.test(clean) || FORBIDDEN_KEYS.has(clean)) {
    throw new Error(`Invalid table name: ${clean}`);
  }
  return clean;
}

function buildInitialSeed(): DbStore {
  const now = new Date().toISOString();
  const catIdBySlug = new Map<string, string>();
  const categories: DbRow[] = JINESHOP_CATEGORIES.map((c, idx) => {
    const id = `cat-${c.key}`;
    catIdBySlug.set(c.key, id);
    return {
      id,
      slug: c.key,
      name: c.title,
      subtitle: c.subtitle ?? null,
      sort_order: idx + 1,
      status: "active",
      deleted_at: null,
      created_at: now,
      updated_at: now,
    };
  });

  const products: DbRow[] = JINESHOP_PRODUCTS.map((p, idx) => {
    const minPrice = p.packages.length
      ? Math.min(...p.packages.map((x) => Number(x.price) || 0))
      : 0;
    return {
      id: `prod-${p.slug}`,
      slug: p.slug,
      name: p.name,
      category_key: p.category,
      category_id: catIdBySlug.get(p.category) ?? null,
      icon: p.icon ?? "🎮",
      image: p.image ?? null,
      image_fallback: p.imageFallback ?? null,
      gradient: p.gradient ?? "from-indigo-600 to-violet-800",
      packages: p.packages,
      price: minPrice,
      stock: 999,
      low_stock_threshold: 5,
      discount_percent: p.discountPercent ?? 0,
      input_label: p.inputLabel ?? "আপনার ইউ আইডি দিন",
      input_placeholder: p.inputPlaceholder ?? "আপনার ইউ আইডি দিন",
      input_fields: p.inputFields ?? [],
      rules: p.rules ?? [],
      description: p.description ?? `${p.name} instant delivery via JineShop.`,
      delivery_time: p.deliveryTime ?? "২ সেকেন্ডে টপআপ",
      video_url: null,
      external_url: null,
      sort_order: idx + 1,
      status: "active",
      deleted_at: null,
      created_at: now,
      updated_at: now,
    };
  });

  const sliders: DbRow[] = [
    {
      id: "slider-1",
      title: "JineShop 2-Second Instant Top-Up",
      image_url: "/images/products/ff-banner-wide.webp",
      link: "/topup/free-fire-bd",
      sort_order: 1,
      status: "active",
      created_at: now,
    },
    {
      id: "slider-2",
      title: "Free Fire Membership & Weekly Special",
      image_url: "/images/products/ff-membership.webp",
      link: "/topup/free-fire-membership",
      sort_order: 2,
      status: "active",
      created_at: now,
    },
    {
      id: "slider-3",
      title: "PUBG Mobile UC & Game Gift Cards",
      image_url: "/images/products/pubg-uc.webp",
      link: "/topup/pubg-uc",
      sort_order: 3,
      status: "active",
      created_at: now,
    },
  ];

  const notices: DbRow[] = [
    {
      id: "notice-1",
      title: "স্বাগতম JineShop-এ!",
      body: "২ সেকেন্ডে অটো ডায়মন্ড ও গেম টপ-আপ। যেকোনো সমস্যায় হোয়াটসঅ্যাপ বা টেলিগ্রাম হেল্পলাইনে যোগাযোগ করুন (সকাল ৮টা – রাত ১২টা)।",
      priority: "high",
      status: "active",
      created_at: now,
    },
  ];

  const paymentMethods: DbRow[] = [
    {
      id: "pm-bkash",
      name: "bKash Personal",
      slug: "bkash",
      type: "mobile_banking",
      account_number: "01612316678",
      account_name: "JineShop Agent",
      instructions: "bKash অ্যাপ থেকে Send Money করে TrxID দিন।",
      status: "active",
      sort_order: 1,
      created_at: now,
    },
    {
      id: "pm-nagad",
      name: "Nagad Personal",
      slug: "nagad",
      type: "mobile_banking",
      account_number: "01612316678",
      account_name: "JineShop Agent",
      instructions: "Nagad অ্যাপ থেকে Send Money করে TrxID দিন।",
      status: "active",
      sort_order: 2,
      created_at: now,
    },
    {
      id: "pm-rocket",
      name: "Rocket Personal",
      slug: "rocket",
      type: "mobile_banking",
      account_number: "01612316678",
      account_name: "JineShop Agent",
      instructions: "Rocket অ্যাপ থেকে Send Money করে TrxID দিন।",
      status: "active",
      sort_order: 3,
      created_at: now,
    },
  ];

  const supportLinks: DbRow[] = [
    {
      id: "sup-whatsapp",
      title: "Whatsapp HelpLine",
      platform: "whatsapp",
      url: "https://wa.me/8801612316678",
      subtitle: "সকাল ৮টা থেকে রাত ১২টা",
      status: "active",
      sort_order: 1,
      created_at: now,
    },
    {
      id: "sup-telegram",
      title: "Telegram HelpLine",
      platform: "telegram",
      url: "https://t.me/+MJCW4jVRpwgwNjBl",
      subtitle: "সকাল ৮টা থেকে রাত ১২টা",
      status: "active",
      sort_order: 2,
      created_at: now,
    },
  ];

  const appConfig: DbRow[] = [
    { key: "site_name", value: { value: "JIN ESHOP" }, updated_at: now },
    { key: "site_tagline", value: { value: "Instant Top-Up Store" }, updated_at: now },
    { key: "currency", value: { value: "BDT" }, updated_at: now },
    { key: "primary_color", value: { value: "#4F46E5" }, updated_at: now },
    { key: "support_whatsapp", value: { value: "https://wa.me/8801612316678" }, updated_at: now },
    { key: "support_telegram", value: { value: "https://t.me/+MJCW4jVRpwgwNjBl" }, updated_at: now },
    { key: "support_hours", value: { value: "সকাল ৮টা থেকে রাত ১২টা" }, updated_at: now },
    { key: "support_email", value: { value: "bdsaymon2645@gmail.com" }, updated_at: now },
    {
      key: "order_notice",
      value: { value: "অর্ডার করার আগে সঠিক UID / লিংক যাচাই করে নিন।" },
      updated_at: now,
    },
    { key: "maintenance_mode", value: { enabled: false, message: "" }, updated_at: now },
  ];

  const adminId = "f52753b6-5dd9-4c4a-9bc1-753bc8281579";
  const profiles: DbRow[] = [
    {
      id: adminId,
      name: "Saymon Admin",
      full_name: "Saymon Admin",
      email: "bdsaymon2645@gmail.com",
      phone: "01612316678",
      balance: 0,
      banned: false,
      avatar_url: null,
      created_at: now,
      updated_at: now,
    },
  ];

  return {
    version: 1,
    tables: {
      categories,
      products,
      sliders,
      notices,
      payment_methods: paymentMethods,
      payment_gateways: paymentMethods,
      support_links: supportLinks,
      social_links: supportLinks,
      app_config: appConfig,
      profiles,
      user_roles: [{ id: "role-admin-1", user_id: adminId, role: "admin", created_at: now }],
      admin_access: [
        { id: "adm-acc-1", user_id: adminId, email: "bdsaymon2645@gmail.com", created_at: now },
      ],
      orders: [],
      offers: [
        {
          id: "offer-1",
          title: "FF Weekly Special Offer",
          product_slug: "freefire-weekly-lite",
          discount_percent: 10,
          status: "active",
          deleted_at: null,
          created_at: now,
        },
        {
          id: "offer-2",
          title: "Free 25 Diamond Promo",
          product_slug: "free-25-diamond",
          discount_percent: 100,
          status: "active",
          deleted_at: null,
          created_at: now,
        },
      ],
      offer_types: [
        { id: "ot-1", name: "Flash Sale", slug: "flash-sale", status: "active", created_at: now },
        { id: "ot-2", name: "Weekly Deal", slug: "weekly-deal", status: "active", created_at: now },
      ],
      coupons: [
        {
          id: "cpn-1",
          code: "JINE10",
          discount_type: "percent",
          discount_value: 10,
          min_order: 100,
          max_uses: 500,
          used_count: 0,
          is_active: true,
          status: "active",
          created_at: now,
        },
      ],
      redeem_codes: [],
      wallet_topups: [],
      wallet_refunds: [],
      wallet_transactions: [],
      payment_verification_logs: [],
      support_tickets: [],
      notifications: [],
      referrals: [],
      content_pages: [],
      content_revisions: [],
      activity_logs: [],
      ai_settings: [],
      ai_permissions: [],
      ai_knowledge: [],
      live_domains: [],
      partners: [],
      database_shards: [],
      device_bans: [],
      admin_login_attempts: [],
      crypto_wallets: [],
      inventory_logs: [],
    },
    authUsers: {},
  };
}

let memoryStore: DbStore | null = null;

function getDbFilePath(): string {
  const override = process.env.JINESHOP_DB_FILE?.trim();
  return assertSafeDbPath(override || DB_FILE);
}

export function resetAppDbCacheForTest(): void {
  memoryStore = null;
}

function loadStore(): DbStore {
  if (memoryStore) return memoryStore;
  try {
    const file = getDbFilePath();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, "utf8");
      const parsed = JSON.parse(raw) as DbStore;
      if (parsed && typeof parsed === "object" && parsed.tables) {
        memoryStore = parsed;
        if (!memoryStore.authUsers) memoryStore.authUsers = {};
        return memoryStore;
      }
    }
  } catch (err) {
    console.error("[app-db] Failed to load persisted DB, seeding fresh store:", err);
  }
  memoryStore = buildInitialSeed();
  persistStore(memoryStore);
  return memoryStore;
}

function persistStore(store: DbStore): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const file = getDbFilePath();
    const tmp = assertSafeDbPath(`${file}.${process.pid}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), "utf8");
    fs.renameSync(tmp, file);
  } catch (err) {
    console.error("[app-db] Persist failed:", err);
  }
}

export function getTableRows(table: string): DbRow[] {
  const safe = assertSafeTable(table);
  const store = loadStore();
  if (!Array.isArray(store.tables[safe])) {
    store.tables[safe] = [];
  }
  return store.tables[safe]!;
}

export function saveStoreNow(): void {
  if (memoryStore) persistStore(memoryStore);
}

function matchLike(value: unknown, pattern: string, caseInsensitive: boolean): boolean {
  const str = String(value ?? "");
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/%/g, ".*")
    .replace(/_/g, ".");
  const re = new RegExp(`^${escaped}$`, caseInsensitive ? "is" : "s");
  return re.test(str);
}

function matchesSingleFilter(row: DbRow, f: QueryFilter): boolean {
  if (f.op === "or") {
    const parts = f.expr.split(",").map((s) => s.trim()).filter(Boolean);
    return parts.some((part) => {
      const m = part.match(/^([a-zA-Z0-9_]+)\.(eq|neq|ilike|like|gt|gte|lt|lte|is)\.(.*)$/);
      if (!m) return false;
      const [, col, op, rawVal] = m;
      const val = rawVal === "null" ? null : rawVal === "true" ? true : rawVal === "false" ? false : rawVal;
      return matchesSingleFilter(row, { op: op as any, col: col!, val });
    });
  }
  const actual = row[f.col];
  switch (f.op) {
    case "eq":
      if (f.val === undefined) return false;
      return actual === f.val || String(actual ?? "") === String(f.val ?? "");
    case "neq":
      return actual !== f.val && String(actual ?? "") !== String(f.val ?? "");
    case "gt":
      return Number(actual) > Number(f.val) || String(actual ?? "") > String(f.val ?? "");
    case "gte":
      return Number(actual) >= Number(f.val) || String(actual ?? "") >= String(f.val ?? "");
    case "lt":
      return Number(actual) < Number(f.val) || String(actual ?? "") < String(f.val ?? "");
    case "lte":
      return Number(actual) <= Number(f.val) || String(actual ?? "") <= String(f.val ?? "");
    case "like":
      return matchLike(actual, String(f.val ?? ""), false);
    case "ilike":
      return matchLike(actual, String(f.val ?? ""), true);
    case "in":
      return Array.isArray(f.val) && f.val.some((v) => v === actual || String(v) === String(actual));
    case "is":
      if (f.val === null) return actual === null || actual === undefined;
      return actual === f.val;
    case "not":
      if (f.operator === "is" && f.val === null) {
        return actual !== null && actual !== undefined;
      }
      if (f.operator === "eq") {
        return actual !== f.val && String(actual ?? "") !== String(f.val ?? "");
      }
      if (f.operator === "in" && Array.isArray(f.val)) {
        return !f.val.includes(actual);
      }
      return true;
    default:
      return true;
  }
}

function hydrateRelations(table: string, rows: DbRow[], columns?: string): DbRow[] {
  const cols = columns || "*";
  const wantCategories = /categories\s*\(/.test(cols);
  const wantProfiles = /profiles(?:![a-z0-9_]+)?\s*\(/.test(cols);
  const wantOrder = /order:orders(?:![a-z0-9_]+)?\s*\(/.test(cols);
  if (!wantCategories && !wantProfiles && !wantOrder) {
    return rows.map((r) => ({ ...r }));
  }

  const catList = wantCategories ? getTableRows("categories") : [];
  const catById = new Map(catList.map((c) => [c.id, c]));
  const catBySlug = new Map(catList.map((c) => [c.slug, c]));

  const profList = wantProfiles ? getTableRows("profiles") : [];
  const profById = new Map(profList.map((p) => [p.id, p]));

  const orderList = wantOrder ? getTableRows("orders") : [];
  const orderById = new Map(orderList.map((o) => [o.id, o]));

  return rows.map((r) => {
    const out: DbRow = { ...r };
    if (wantCategories) {
      const cat =
        (r.category_id ? catById.get(r.category_id) : undefined) ??
        (r.category_key ? catBySlug.get(r.category_key) : undefined) ??
        null;
      out.categories = cat ? { id: cat.id, name: cat.name, slug: cat.slug } : null;
    }
    if (wantProfiles) {
      const prof = r.user_id ? profById.get(r.user_id) ?? null : null;
      out.profiles = prof
        ? { id: prof.id, name: prof.name ?? prof.full_name, email: prof.email }
        : null;
    }
    if (wantOrder) {
      const ord = r.order_id ? orderById.get(r.order_id) ?? null : null;
      out.order = ord ? { id: ord.id, payment_status: ord.payment_status ?? null } : null;
    }
    return out;
  });
}

function sanitizeRowForStorage(input: DbRow): DbRow {
  const out: DbRow = {};
  for (const [k, v] of Object.entries(input)) {
    if (FORBIDDEN_KEYS.has(k) || v === undefined) continue;
    out[k] = v;
  }
  return out;
}

export function executeDbQuery(
  spec: DbQuerySpec,
  actor: AuthActor,
): { data: any; error: { message: string; code?: string } | null; count: number | null } {
  let table: string;
  try {
    table = assertSafeTable(spec.table);
  } catch (e) {
    return { data: null, error: { message: (e as Error).message }, count: null };
  }

  // Enforce RBAC
  if (!actor.isAdmin) {
    if (spec.action === "select") {
      if (PUBLIC_READ_TABLES.has(table)) {
        // Allowed publicly
      } else if (actor.authenticated && actor.userId && table in CUSTOMER_OWNED_TABLES) {
        // Allowed for own rows only (filter injected below)
      } else {
        return {
          data: null,
          error: { message: "Authentication required", code: "401" },
          count: null,
        };
      }
    } else {
      // Non-admin writes
      if (!actor.authenticated || !actor.userId) {
        return {
          data: null,
          error: { message: "Admin or user sign-in required", code: "401" },
          count: null,
        };
      }
      const policy = CUSTOMER_OWNED_TABLES[table];
      if (!policy) {
        return {
          data: null,
          error: { message: "Admin access required for this action", code: "403" },
          count: null,
        };
      }
      if (spec.action === "insert" && !policy.canInsert) {
        return {
          data: null,
          error: { message: "Permission denied", code: "403" },
          count: null,
        };
      }
      if (spec.action === "update" && !policy.safeUpdateCols) {
        return {
          data: null,
          error: { message: "Permission denied", code: "403" },
          count: null,
        };
      }
      if (spec.action === "delete" || spec.action === "upsert") {
        return {
          data: null,
          error: { message: "Admin access required", code: "403" },
          count: null,
        };
      }
    }
  }

  const rows = getTableRows(table);
  const filters: QueryFilter[] = [...(spec.filters ?? [])];

  // Scope customer queries to their own rows
  if (!actor.isAdmin && !PUBLIC_READ_TABLES.has(table) && table in CUSTOMER_OWNED_TABLES) {
    const ownerCol = CUSTOMER_OWNED_TABLES[table]!.ownerCol;
    filters.push({ op: "eq", col: ownerCol, val: actor.userId });
  }

  if (spec.action === "select") {
    let matched = rows.filter((r) => filters.every((f) => matchesSingleFilter(r, f)));
    const totalCount = matched.length;

    if (spec.orders?.length) {
      matched = [...matched].sort((a, b) => {
        for (const o of spec.orders!) {
          const av = a[o.col];
          const bv = b[o.col];
          if (av === bv) continue;
          if (av == null) return o.ascending ? 1 : -1;
          if (bv == null) return o.ascending ? -1 : 1;
          const cmp =
            typeof av === "number" && typeof bv === "number"
              ? av - bv
              : String(av).localeCompare(String(bv));
          if (cmp !== 0) return o.ascending ? cmp : -cmp;
        }
        return 0;
      });
    }

    if (spec.range) {
      const [from, to] = spec.range;
      matched = matched.slice(from, to + 1);
    }
    if (typeof spec.limit === "number") {
      matched = matched.slice(0, spec.limit);
    }

    if (spec.head) {
      return { data: null, error: null, count: spec.count ? totalCount : null };
    }

    const hydrated = hydrateRelations(table, matched, spec.columns);
    if (spec.single) {
      if (hydrated.length === 0) {
        return { data: null, error: { message: "Row not found", code: "PGRST116" }, count: totalCount };
      }
      return { data: hydrated[0], error: null, count: spec.count ? totalCount : null };
    }
    if (spec.maybeSingle) {
      return { data: hydrated[0] ?? null, error: null, count: spec.count ? totalCount : null };
    }
    return { data: hydrated, error: null, count: spec.count ? totalCount : null };
  }

  if (spec.action === "insert") {
    const items = Array.isArray(spec.payload) ? spec.payload : spec.payload ? [spec.payload] : [];
    const now = new Date().toISOString();
    const inserted: DbRow[] = [];
    for (const raw of items) {
      const clean = sanitizeRowForStorage(raw);
      if (!actor.isAdmin && table in CUSTOMER_OWNED_TABLES) {
        const ownerCol = CUSTOMER_OWNED_TABLES[table]!.ownerCol;
        clean[ownerCol] = actor.userId;
        if (table === "orders") {
          clean.status = clean.payment_method === "Wallet Pay" ? "processing" : "pending";
          clean.payment_status = clean.payment_method === "Wallet Pay" ? "verified" : "unpaid";
        }
        if (table === "wallet_topups") {
          clean.status = "pending";
        }
      }
      if (!clean.id && table !== "app_config") {
        clean.id = randomUUID();
      }
      if (!clean.created_at) clean.created_at = now;
      clean.updated_at = now;
      if (table === "products") {
        if (clean.deleted_at === undefined) clean.deleted_at = null;
        if (clean.category_id && !clean.category_key) {
          const cat = getTableRows("categories").find((c) => c.id === clean.category_id);
          if (cat?.slug) clean.category_key = cat.slug;
        }
      }
      rows.unshift(clean);
      inserted.push({ ...clean });
    }
    // Sync mirror tables if needed
    if (table === "payment_methods") {
      loadStore().tables["payment_gateways"] = rows.map((r) => ({ ...r }));
    } else if (table === "payment_gateways") {
      loadStore().tables["payment_methods"] = rows.map((r) => ({ ...r }));
    }
    saveStoreNow();
    const hydrated = hydrateRelations(table, inserted, spec.columns);
    if (spec.single || spec.maybeSingle) {
      return { data: hydrated[0] ?? null, error: null, count: inserted.length };
    }
    return { data: hydrated, error: null, count: inserted.length };
  }

  if (spec.action === "upsert") {
    const items = Array.isArray(spec.payload) ? spec.payload : spec.payload ? [spec.payload] : [];
    const conflictCol = (spec.onConflict || (table === "app_config" ? "key" : "id")).split(",")[0]!.trim();
    const now = new Date().toISOString();
    const out: DbRow[] = [];
    for (const raw of items) {
      const clean = sanitizeRowForStorage(raw);
      clean.updated_at = now;
      const idx = rows.findIndex(
        (r) => clean[conflictCol] !== undefined && r[conflictCol] === clean[conflictCol],
      );
      if (idx >= 0) {
        rows[idx] = { ...rows[idx], ...clean };
        out.push({ ...rows[idx] });
      } else {
        if (!clean.id && table !== "app_config") clean.id = randomUUID();
        if (!clean.created_at) clean.created_at = now;
        rows.unshift(clean);
        out.push({ ...clean });
      }
    }
    saveStoreNow();
    const hydrated = hydrateRelations(table, out, spec.columns);
    if (spec.single || spec.maybeSingle) {
      return { data: hydrated[0] ?? null, error: null, count: out.length };
    }
    return { data: hydrated, error: null, count: out.length };
  }

  if (spec.action === "update") {
    const rawPatch = sanitizeRowForStorage((spec.payload as DbRow) ?? {});
    const patch: DbRow = {};
    if (!actor.isAdmin && table in CUSTOMER_OWNED_TABLES) {
      const allowed = new Set(CUSTOMER_OWNED_TABLES[table]!.safeUpdateCols ?? []);
      for (const [k, v] of Object.entries(rawPatch)) {
        if (allowed.has(k)) patch[k] = v;
      }
    } else {
      Object.assign(patch, rawPatch);
    }
    patch.updated_at = new Date().toISOString();
    if (table === "products" && patch.category_id) {
      const cat = getTableRows("categories").find((c) => c.id === patch.category_id);
      if (cat?.slug) patch.category_key = cat.slug;
    }

    const updated: DbRow[] = [];
    for (let i = 0; i < rows.length; i++) {
      if (filters.every((f) => matchesSingleFilter(rows[i]!, f))) {
        rows[i] = { ...rows[i], ...patch };
        updated.push({ ...rows[i] });
      }
    }
    if (table === "payment_methods") {
      loadStore().tables["payment_gateways"] = rows.map((r) => ({ ...r }));
    } else if (table === "payment_gateways") {
      loadStore().tables["payment_methods"] = rows.map((r) => ({ ...r }));
    }
    saveStoreNow();
    const hydrated = hydrateRelations(table, updated, spec.columns);
    if (spec.single) {
      if (!hydrated.length) {
        return { data: null, error: { message: "Row not found", code: "PGRST116" }, count: 0 };
      }
      return { data: hydrated[0], error: null, count: hydrated.length };
    }
    if (spec.maybeSingle) {
      return { data: hydrated[0] ?? null, error: null, count: hydrated.length };
    }
    return { data: hydrated, error: null, count: hydrated.length };
  }

  if (spec.action === "delete") {
    const deleted: DbRow[] = [];
    const remaining: DbRow[] = [];
    for (const r of rows) {
      if (filters.every((f) => matchesSingleFilter(r, f))) {
        deleted.push(r);
      } else {
        remaining.push(r);
      }
    }
    loadStore().tables[table] = remaining;
    if (table === "payment_methods") {
      loadStore().tables["payment_gateways"] = remaining.map((r) => ({ ...r }));
    } else if (table === "payment_gateways") {
      loadStore().tables["payment_methods"] = remaining.map((r) => ({ ...r }));
    }
    saveStoreNow();
    return { data: deleted, error: null, count: deleted.length };
  }

  return { data: null, error: { message: "Unsupported action" }, count: null };
}

export function executeDbRpc(
  fn: string,
  args: Record<string, unknown>,
  actor: AuthActor,
): { data: any; error: { message: string } | null } {
  const now = new Date().toISOString();

  if (fn === "check_device_ban") {
    const deviceId = String(args._device_id ?? args.device_id ?? "");
    const ban = getTableRows("device_bans").find(
      (b) => b.device_id === deviceId && b.banned_until && new Date(b.banned_until).getTime() > Date.now(),
    );
    return {
      data: ban
        ? { banned: true, banned_until: ban.banned_until, reason: ban.reason || "too_many_attempts" }
        : { banned: false },
      error: null,
    };
  }

  if (fn === "record_admin_login_attempt") {
    const deviceId = String(args._device_id ?? "");
    const email = String(args._email ?? "");
    const ok = Boolean(args._ok);
    getTableRows("admin_login_attempts").unshift({
      id: randomUUID(),
      device_id: deviceId,
      email,
      ok,
      created_at: now,
    });
    saveStoreNow();
    return { data: { banned: false }, error: null };
  }

  if (fn === "adjust_admin_inventory_stock") {
    if (!actor.isAdmin) {
      return { data: null, error: { message: "Admin access required" } };
    }
    const productId = String(args._product_id ?? "");
    const change = Number(args._change ?? 0);
    const reason = String(args._reason ?? "Manual stock update");
    const products = getTableRows("products");
    const prod = products.find((p) => p.id === productId);
    if (!prod) return { data: null, error: { message: "Product not found" } };
    const nextStock = Math.max(0, Number(prod.stock ?? 0) + change);
    prod.stock = nextStock;
    prod.updated_at = now;
    getTableRows("inventory_logs").unshift({
      id: randomUUID(),
      product_id: productId,
      change,
      resulting_stock: nextStock,
      reason,
      actor_id: actor.userId,
      created_at: now,
    });
    saveStoreNow();
    return { data: { ok: true, stock: nextStock }, error: null };
  }

  if (fn === "approve_wallet_topup") {
    if (!actor.isAdmin) {
      return { data: null, error: { message: "Admin access required" } };
    }
    const topupId = String(args._topup_id ?? "");
    const topups = getTableRows("wallet_topups");
    const row = topups.find((t) => t.id === topupId);
    if (!row) return { data: { ok: false, reason: "not_found" }, error: null };
    if (row.status !== "pending") {
      return { data: { ok: false, reason: "already_processed" }, error: null };
    }
    row.status = "approved";
    row.approved_by = actor.userId;
    row.approved_at = now;
    row.matched_sms = String(args._sms ?? "Approved in JineShop admin");
    const profiles = getTableRows("profiles");
    const prof = profiles.find((p) => p.id === row.user_id);
    if (prof) {
      prof.balance = Number(prof.balance ?? 0) + Number(row.amount ?? 0);
      prof.updated_at = now;
    }
    getTableRows("wallet_transactions").unshift({
      id: randomUUID(),
      user_id: row.user_id,
      amount: Number(row.amount ?? 0),
      type: "credit",
      description: `Wallet top-up approved (${row.method || "Manual"})`,
      created_at: now,
    });
    saveStoreNow();
    return { data: { ok: true, balance: prof?.balance ?? 0 }, error: null };
  }

  if (fn === "pay_order_with_wallet") {
    if (!actor.authenticated || !actor.userId) {
      return { data: null, error: { message: "Sign-in required" } };
    }
    const amount = Number(args._amount ?? args.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { data: null, error: { message: "Invalid amount" } };
    }
    const profiles = getTableRows("profiles");
    const prof = profiles.find((p) => p.id === actor.userId);
    if (!prof || Number(prof.balance ?? 0) < amount) {
      return { data: null, error: { message: "পর্যাপ্ত ওয়ালেট ব্যালেন্স নেই।" } };
    }
    prof.balance = Number(prof.balance ?? 0) - amount;
    prof.updated_at = now;
    getTableRows("wallet_transactions").unshift({
      id: randomUUID(),
      user_id: actor.userId,
      amount: -amount,
      type: "debit",
      description: String(args._note ?? "Order payment via Wallet"),
      created_at: now,
    });
    saveStoreNow();
    return { data: { ok: true, balance: prof.balance }, error: null };
  }

  return { data: null, error: null };
}

export function authSignUp(input: {
  email: string;
  password: string;
  name?: string;
  phone?: string;
  role?: "admin" | "customer";
}): {
  ok: boolean;
  error?: string;
  user?: { id: string; email: string; name: string; role: "admin" | "customer" };
  session?: { access_token: string; expires_at: number };
} {
  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes("@")) return { ok: false, error: "সঠিক ইমেইল দিন।" };
  if (!input.password || input.password.length < 6) {
    return { ok: false, error: "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।" };
  }
  const store = loadStore();
  if (store.authUsers[email]) {
    return { ok: false, error: "এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে।" };
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  const name = (input.name || email.split("@")[0] || "Customer").trim();
  const role: "admin" | "customer" =
    input.role === "admin" || isApprovedAdminEmail(email) ? "admin" : "customer";
  store.authUsers[email] = {
    id,
    email,
    name,
    phone: input.phone?.trim() || null,
    passwordHash: hashPasswordScrypt(input.password),
    role,
    created_at: now,
  };
  const profiles = getTableRows("profiles");
  if (!profiles.some((p) => p.id === id)) {
    profiles.unshift({
      id,
      name,
      full_name: name,
      email,
      phone: input.phone?.trim() || null,
      balance: 0,
      banned: false,
      avatar_url: null,
      created_at: now,
      updated_at: now,
    });
  }
  if (role === "admin") {
    getTableRows("user_roles").unshift({ id: randomUUID(), user_id: id, role: "admin", created_at: now });
    getTableRows("admin_access").unshift({ id: randomUUID(), user_id: id, email, created_at: now });
  }
  saveStoreNow();
  const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
  const token = signUserBearerToken(id, email, role, expiresAt);
  return {
    ok: true,
    user: { id, email, name, role },
    session: { access_token: token, expires_at: Math.floor(expiresAt / 1000) },
  };
}

export function authSignIn(input: { email: string; password: string }): {
  ok: boolean;
  error?: string;
  user?: { id: string; email: string; name: string; role: "admin" | "customer" };
  session?: { access_token: string; expires_at: number };
} {
  const email = input.email.trim().toLowerCase();
  const store = loadStore();
  const record = store.authUsers[email];
  if (!record) {
    return { ok: false, error: "ইমেইল বা পাসওয়ার্ড সঠিক নয়।" };
  }
  if (!verifyPasswordScrypt(input.password, record.passwordHash)) {
    return { ok: false, error: "ইমেইল বা পাসওয়ার্ড সঠিক নয়।" };
  }
  const prof = getTableRows("profiles").find((p) => p.id === record.id);
  if (prof?.banned) {
    return { ok: false, error: "আপনার অ্যাকাউন্টটি সাময়িকভাবে বন্ধ করা হয়েছে।" };
  }
  const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
  const token = signUserBearerToken(record.id, record.email, record.role, expiresAt);
  return {
    ok: true,
    user: { id: record.id, email: record.email, name: record.name, role: record.role },
    session: { access_token: token, expires_at: Math.floor(expiresAt / 1000) },
  };
}

export function authUpdatePassword(email: string, newPassword: string): { ok: boolean; error?: string } {
  const clean = email.trim().toLowerCase();
  if (!newPassword || newPassword.length < 6) {
    return { ok: false, error: "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।" };
  }
  const store = loadStore();
  const record = store.authUsers[clean];
  if (!record) return { ok: false, error: "অ্যাকাউন্ট পাওয়া যায়নি।" };
  record.passwordHash = hashPasswordScrypt(newPassword);
  saveStoreNow();
  return { ok: true };
}
