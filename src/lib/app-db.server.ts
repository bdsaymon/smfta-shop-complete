import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { JINESHOP_CATEGORIES, JINESHOP_PRODUCTS } from "@/lib/jineshop-catalog";
import { parseRedeemValue } from "@/lib/redeem-value";
import { DEFAULT_AI_PERMISSIONS } from "@/lib/ai-permissions-defaults";
import {
  decryptApiKeyFromStorage,
  encryptApiKeyForStorage,
  hashPasswordScrypt,
  isApprovedAdminEmail,
  signUserBearerToken,
  verifyPasswordScrypt,
  type StoredScryptHash,
} from "@/lib/admin-session.server";
import {
  ALL_28_FIRESTORE_COLLECTIONS,
  deleteRowsFromFirestore,
  ensurePreFirebaseMigrationBackup,
  hydrateServerRowFromStorage,
  pullPublicCollectionsFromFirestore,
  storeImageInFirebaseStorageServer,
  syncRowsToFirestore,
  validateImageMimeAndSize,
} from "@/lib/firestore-bridge.server";
import {
  mergePulledSupabaseTables,
  pullStoreFromSupabase,
  pushTablesToSupabase,
  resolvePrimarySupabaseConfigFromRows,
  type PrimarySupabaseConfig,
} from "@/lib/supabase-sync.server";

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
  "product_variants",
  "product_images",
  "sliders",
  "offers",
  "offer_types",
  "app_config",
  "app_settings",
  "notices",
  "notice_board",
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
  "reviews",
  "copyright_policies",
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
  redeem_code_redemptions: { ownerCol: "user_id", canInsert: false },
  payment_verification_logs: { ownerCol: "user_id", canInsert: true },
  user_roles: { ownerCol: "user_id", canInsert: false },
  admin_access: { ownerCol: "user_id", canInsert: false },
};

const DATA_DIR =
  process.env.VERCEL === "1"
    ? path.resolve(os.tmpdir(), "smfta-data")
    : path.resolve(process.cwd(), ".data");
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

const PRIVATE_APP_CONFIG_KEYS = new Set([
  "site_assistant_prompt",
  "admin_assistant_prompt",
  "copyright_ai_internal_instruction",
  "telegram_bot_token",
  "telegram_webhook_secret",
  "shard_routing",
  "admin_inbound_mcp_config",
]);

export function isPrivateAppConfigKey(key: unknown): boolean {
  const k = String(key ?? "").trim().toLowerCase();
  if (!k) return true;
  if (PRIVATE_APP_CONFIG_KEYS.has(k)) return true;
  if (k.startsWith("env_override:") || k.startsWith("env:") || k.startsWith("telegram_secret:")) {
    return true;
  }
  return /(secret|token|password|private|internal|_api_key|service_key|assistant_prompt|inbound_mcp|mcp_inbound)/i.test(k);
}

function replaceLegacyBrandText(input: unknown): unknown {
  if (typeof input !== "string") return input;
  return input
    .replace(/\bJIN\s*ESHOP\b/gi, "SMFTA SHOP")
    .replace(/\bJine\s*Shop\b/gi, "SMFTA SHOP")
    .replace(/\bJineShop\b/gi, "SMFTA SHOP")
    .replace(/\bJINE10\b/g, "SMFTA10");
}

function migrateStoreInPlace(store: DbStore): boolean {
  let changed = false;
  const requiredTables = [
    "ai_api_keys",
    "ai_internal_instructions",
    "ai_chats",
    "admin_assistant_audit",
    "admin_mode_attempts",
    "rate_limit_logs",
    "db_shards",
    "partner_api_logs",
    "partner_wallet_transactions",
    "partner_webhook_deliveries",
    "ai_permission_audit",
    "ai_knowledge_docs",
    "app_settings",
    "rate_limit_hits",
    "payment_sms_inbox",
    "live_chat_conversations",
    "live_chat_messages",
    "live_chat_admin_link",
    "live_chat_pairing_codes",
    "activity_log",
    "shard_routing",
    "payment_api_keys",
    "redeem_code_redemptions",
    "support_ticket_messages",
    "wallet_refunds",
    "wallet_transactions",
    "inventory_movements",
    ...ALL_28_FIRESTORE_COLLECTIONS,
    "image_approval_queue",
    "image_approval_history",
    "chat_conversations",
    "chat_messages",
    "vouchers",
    "partner_applications",
    "payments",
    "uploaded_assets",
  ];
  for (const t of requiredTables) {
    if (!Array.isArray(store.tables[t])) {
      store.tables[t] = [];
      changed = true;
    }
  }
  if ((store.tables.activity_logs?.length ?? 0) > 0 && (store.tables.activity_log?.length ?? 0) === 0) {
    store.tables.activity_log = [...store.tables.activity_logs!];
    changed = true;
  }
  if ((store.tables.activity_log?.length ?? 0) > 0 && (store.tables.admin_activity_logs?.length ?? 0) === 0) {
    store.tables.admin_activity_logs = [...store.tables.activity_log!];
    changed = true;
  }

  // Heal malformed slider image URLs and upgrade legacy default product-card sliders to custom SMFTA banners
  const legacySliderUpgrades: Record<
    string,
    { title: string; image_url: string; link: string; sort_order: number }
  > = {
    "slider-1": {
      title: "Muse AI টোকেন অ্যাকাউন্ট ও AI সাবস্ক্রিপশন",
      image_url: "/images/banners/smfta-ai-moss.jpg",
      link: "/topup/moss-ai-tokens",
      sort_order: 1,
    },
    "slider-2": {
      title: "SMFTA SHOP — ২ সেকেন্ডে অটো গেম টপ-আপ",
      image_url: "/images/banners/smfta-gaming.jpg",
      link: "/topup/free-fire-bd",
      sort_order: 2,
    },
    "slider-3": {
      title: "VIP ডিজিটাল সাবস্ক্রিপশন ও গিফট কার্ড",
      image_url: "/images/banners/smfta-vip-subs.jpg",
      link: "/shop",
      sort_order: 3,
    },
  };
  const legacyDefaultImages = new Set([
    "/images/products/ff-banner-wide.webp",
    "/images/products/ff-membership.webp",
    "/images/products/pubg-uc.webp",
  ]);
  for (const s of store.tables.sliders ?? []) {
    if (typeof s.title === "string" && s.title.includes("Moss AI")) {
      s.title = s.title.replace(/Moss AI/g, "Muse AI");
      changed = true;
    }
    if (typeof s.image_url === "string") {
      const trimmed = s.image_url.trim();
      if (/^\/https?:\/\//i.test(trimmed) || /ibb\.co\/Cpr2GSn8/i.test(trimmed)) {
        s.image_url = "/images/banners/smfta-gaming.jpg";
        changed = true;
      } else if (
        typeof s.id === "string" &&
        legacySliderUpgrades[s.id] &&
        legacyDefaultImages.has(trimmed)
      ) {
        const up = legacySliderUpgrades[s.id]!;
        s.title = up.title;
        s.image_url = up.image_url;
        s.link = up.link;
        s.sort_order = up.sort_order;
        changed = true;
      }
    }
  }

  // Ensure AI Subscriptions category + 5 flagship AI products (including Moss AI) exist idempotently
  const nowMigrate = new Date().toISOString();
  const catList = (store.tables.categories ??= []);
  for (const c of catList) {
    if (c.slug === "special-offers" && c.name === "SPACIAL OFFERS") {
      c.name = "SPECIAL OFFERS";
      changed = true;
    }
    if (c.slug === "ai-subscriptions" && typeof c.subtitle === "string" && c.subtitle.includes("Moss AI")) {
      c.subtitle = c.subtitle.replace(/Moss AI/g, "Muse AI");
      changed = true;
    }
  }
  const hasAiCat = catList.some((c) => c.slug === "ai-subscriptions");
  if (!hasAiCat) {
    // Shift sort_order of categories after ff-top-up so AI Subscriptions appears prominently near the top
    for (const c of catList) {
      if (typeof c.sort_order === "number" && c.sort_order >= 2) {
        c.sort_order += 1;
      }
    }
    catList.push({
      id: "cat-ai-subscriptions",
      slug: "ai-subscriptions",
      name: "AI SUBSCRIPTIONS & TOKENS",
      subtitle: "Muse AI টোকেন অ্যাকাউন্ট, Claude Pro, Gemini AI Pro, Cursor ও Perplexity",
      sort_order: 2,
      status: "active",
      deleted_at: null,
      created_at: nowMigrate,
      updated_at: nowMigrate,
    });
    changed = true;
  }

  const prodList = (store.tables.products ??= []);
  const museSeed = JINESHOP_PRODUCTS.find((x) => x.slug === "moss-ai-tokens");
  for (const existing of prodList) {
    if (existing.slug === "moss-ai-tokens" && museSeed) {
      if (
        existing.name === "MOSS AI TOKENS & ACCOUNT" ||
        existing.image === "/images/products/moss-ai.jpg"
      ) {
        existing.name = museSeed.name;
        existing.image = museSeed.image;
        existing.image_fallback = museSeed.imageFallback;
        existing.description = museSeed.description;
        existing.packages = museSeed.packages;
        existing.updated_at = nowMigrate;
        changed = true;
      }
    }
  }
  const existingSlugs = new Set(prodList.map((p) => String(p.slug ?? "")));
  const aiSeedSlugs = new Set([
    "moss-ai-tokens",
    "claude-pro-ai",
    "gemini-ai-pro",
    "cursor-pro-ai",
    "perplexity-pro-ai",
  ]);
  for (const p of JINESHOP_PRODUCTS) {
    if (!aiSeedSlugs.has(p.slug) || existingSlugs.has(p.slug)) continue;
    const minPrice = p.packages.length
      ? Math.min(...p.packages.map((x) => Number(x.price) || 0))
      : 0;
    prodList.push({
      id: `prod-${p.slug}`,
      slug: p.slug,
      name: p.name,
      category_key: p.category,
      category_id: "cat-ai-subscriptions",
      icon: p.icon ?? "🧠",
      image: p.image ?? null,
      image_fallback: p.imageFallback ?? null,
      gradient: p.gradient ?? "from-emerald-600 to-teal-900",
      packages: p.packages,
      price: minPrice,
      stock: 999,
      low_stock_threshold: 5,
      discount_percent: p.discountPercent ?? 0,
      input_label: p.inputLabel ?? "আপনার WhatsApp নাম্বার বা ইমেইল দিন",
      input_placeholder: p.inputPlaceholder ?? "01XXXXXXXXX / email@gmail.com",
      input_fields: p.inputFields ?? [],
      rules: p.rules ?? [],
      description: p.description ?? `${p.name} instant delivery via SMFTA SHOP.`,
      delivery_time: p.deliveryTime ?? "৫–১৫ মিনিট",
      video_url: null,
      external_url: null,
      sort_order: prodList.length + 1,
      status: "active",
      deleted_at: null,
      created_at: nowMigrate,
      updated_at: nowMigrate,
    });
    changed = true;
  }

  // Upgrade legacy JineShop/JIN ESHOP seed values to SMFTA SHOP cleanly
  const appConfig = store.tables.app_config ?? [];
  for (const row of appConfig) {
    if (row.key === "site_name") {
      const val =
        row.value && typeof row.value === "object" && "value" in row.value
          ? row.value.value
          : row.value;
      if (typeof val === "string" && /jin\s*e?shop/i.test(val)) {
        row.value = { value: "SMFTA SHOP" };
        changed = true;
      }
    }
    if (row.key === "site_assistant_prompt" && row.is_public !== false) {
      row.is_public = false;
      changed = true;
    }
  }

  for (const tableName of ["sliders", "notices", "payment_methods", "payment_gateways", "products"]) {
    const list = store.tables[tableName] ?? [];
    for (const row of list) {
      for (const field of ["title", "body", "account_name", "description", "instructions"]) {
        if (typeof row[field] === "string" && /jin\s*e?shop/i.test(row[field])) {
          row[field] = replaceLegacyBrandText(row[field]);
          changed = true;
        }
      }
    }
  }

  for (const c of store.tables.coupons ?? []) {
    if (c.code === "JINE10") {
      c.code = "SMFTA10";
      changed = true;
    }
  }

  // Ensure every ai_api_keys row has an explicit ai_scope ("website" | "admin") and encrypted storage
  for (const k of store.tables.ai_api_keys ?? []) {
    if (k.ai_scope !== "admin" && k.ai_scope !== "website") {
      k.ai_scope = "website";
      changed = true;
    }
    const rawKey = String(k.api_key_plain || k.api_key || "").trim();
    if (rawKey && !rawKey.startsWith("enc:v1:")) {
      const { encrypted, fingerprint } = encryptApiKeyForStorage(rawKey);
      k.api_key_encrypted = encrypted;
      k.key_fingerprint = fingerprint;
      k.api_key = encrypted;
      delete k.api_key_plain;
      changed = true;
    }
  }

  // Idempotently populate product_variants and product_images from products if empty
  if ((store.tables.product_variants?.length ?? 0) === 0 && (store.tables.products?.length ?? 0) > 0) {
    const nowIso = new Date().toISOString();
    const variants: DbRow[] = [];
    for (const p of store.tables.products ?? []) {
      const pkgs = Array.isArray(p.packages) ? p.packages : [];
      pkgs.forEach((pkg: any, idx: number) => {
        variants.push({
          id: `${p.id}-var-${idx + 1}`,
          product_id: p.id,
          product_slug: p.slug,
          label: String(pkg?.label ?? `Package ${idx + 1}`),
          value: String(pkg?.value ?? pkg?.label ?? ""),
          price: Number(pkg?.price ?? 0),
          is_active: true,
          sort_order: idx + 1,
          created_at: nowIso,
        });
      });
    }
    store.tables.product_variants = variants;
    changed = true;
  }

  if ((store.tables.product_images?.length ?? 0) === 0 && (store.tables.products?.length ?? 0) > 0) {
    const nowIso = new Date().toISOString();
    store.tables.product_images = (store.tables.products ?? [])
      .filter((p) => p.image || p.image_url)
      .map((p) => ({
        id: `img-${p.id}`,
        product_id: p.id,
        storage_path: p.storage_path || `products/${p.slug}.webp`,
        download_url: p.image_url || p.image,
        content_type: "image/webp",
        size_bytes: 0,
        approved_by: "system-migration",
        created_at: nowIso,
      }));
    changed = true;
  }

  if ((store.tables.copyright_policies?.length ?? 0) === 0) {
    const nowIso = new Date().toISOString();
    store.tables.copyright_policies = [
      {
        id: "cp-firebase-storage",
        domain: "firebasestorage.googleapis.com",
        policy: "allowed",
        notes: "Official SMFTA SHOP Firebase Storage bucket",
        updated_at: nowIso,
      },
      {
        id: "cp-external-default",
        domain: "*",
        policy: "require_approval",
        notes: "All external product images must pass through Admin Image Approval Queue before downloading to Firebase Storage. Hotlinking is strictly prohibited.",
        updated_at: nowIso,
      },
    ];
    changed = true;
  }

  if ((store.tables.system_config?.length ?? 0) === 0) {
    const nowIso = new Date().toISOString();
    store.tables.system_config = [
      {
        id: "sys-architecture",
        config_key: "architecture",
        config_value: {
          primaryDatabase: "Cloud Firestore",
          authentication: "Firebase Authentication",
          storage: "Firebase Storage",
          aiEngine: "Google AI Studio / Gemini API",
          offlinePolicy: "read_only_public_cache_strict_financial_guard",
        },
        updated_at: nowIso,
      },
    ];
    changed = true;
  }

  // Seed default AI permissions if empty so Admin AI has full permissions ready
  if (!Array.isArray(store.tables.ai_permissions) || store.tables.ai_permissions.length === 0) {
    const now = new Date().toISOString();
    store.tables.ai_permissions = DEFAULT_AI_PERMISSIONS.map((p) => ({
      ...p,
      enabled: true,
      requires_confirmation: false,
      updated_at: now,
    }));
    changed = true;
  }

  if ((store.tables.ai_tools?.length ?? 0) === 0 && (store.tables.ai_permissions?.length ?? 0) > 0) {
    store.tables.ai_tools = store.tables.ai_permissions!.map((p) => ({
      id: `tool-${p.tool_key || p.id}`,
      name: p.tool_key || p.label,
      ai_scope: "admin",
      requires_confirmation: Boolean(p.requires_confirmation),
      is_enabled: p.enabled !== false,
    }));
    changed = true;
  }

  if ((store.tables.ai_model_configs?.length ?? 0) === 0) {
    const nowIso = new Date().toISOString();
    store.tables.ai_model_configs = [
      {
        id: "model-cfg-admin-primary",
        provider: "google",
        model_id: "gemini-3-flash-preview",
        display_name: "Gemini 3 Flash Preview (Admin AI)",
        ai_scope: "admin",
        is_primary: true,
        is_enabled: true,
        fallback_model_id: "gemini-3.1-pro-preview",
        updated_at: nowIso,
      },
      {
        id: "model-cfg-admin-pro",
        provider: "google",
        model_id: "gemini-3.1-pro-preview",
        display_name: "Gemini 3.1 Pro Preview (Admin AI Reasoning)",
        ai_scope: "admin",
        is_primary: false,
        is_enabled: true,
        fallback_model_id: "gemini-3-flash-preview",
        updated_at: nowIso,
      },
      {
        id: "model-cfg-website-primary",
        provider: "google",
        model_id: "gemini-3-flash-preview",
        display_name: "Gemini 3 Flash Preview (Website Customer AI)",
        ai_scope: "website",
        is_primary: true,
        is_enabled: true,
        fallback_model_id: null,
        updated_at: nowIso,
      },
    ];
    changed = true;
  }

  return changed;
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
      description: p.description ?? `${p.name} instant delivery via SMFTA SHOP.`,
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
      title: "Muse AI টোকেন অ্যাকাউন্ট ও AI সাবস্ক্রিপশন",
      image_url: "/images/banners/smfta-ai-moss.jpg",
      link: "/topup/moss-ai-tokens",
      sort_order: 1,
      status: "active",
      created_at: now,
    },
    {
      id: "slider-2",
      title: "SMFTA SHOP — ২ সেকেন্ডে অটো গেম টপ-আপ",
      image_url: "/images/banners/smfta-gaming.jpg",
      link: "/topup/free-fire-bd",
      sort_order: 2,
      status: "active",
      created_at: now,
    },
    {
      id: "slider-3",
      title: "VIP ডিজিটাল সাবস্ক্রিপশন ও গিফট কার্ড",
      image_url: "/images/banners/smfta-vip-subs.jpg",
      link: "/shop",
      sort_order: 3,
      status: "active",
      created_at: now,
    },
  ];

  const notices: DbRow[] = [
    {
      id: "notice-1",
      title: "স্বাগতম SMFTA SHOP-এ!",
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
      account_name: "SMFTA SHOP Agent",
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
      account_name: "SMFTA SHOP Agent",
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
      account_name: "SMFTA SHOP Agent",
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
    { key: "site_name", value: { value: "SMFTA SHOP" }, is_public: true, updated_at: now },
    { key: "site_tagline", value: { value: "Instant Top-Up Store" }, is_public: true, updated_at: now },
    { key: "currency", value: { value: "BDT" }, is_public: true, updated_at: now },
    { key: "primary_color", value: { value: "#4F46E5" }, is_public: true, updated_at: now },
    { key: "support_whatsapp", value: { value: "https://wa.me/8801612316678" }, is_public: true, updated_at: now },
    { key: "support_telegram", value: { value: "https://t.me/+MJCW4jVRpwgwNjBl" }, is_public: true, updated_at: now },
    { key: "support_hours", value: { value: "সকাল ৮টা থেকে রাত ১২টা" }, is_public: true, updated_at: now },
    { key: "support_email", value: { value: "bdsaymon2645@gmail.com" }, is_public: true, updated_at: now },
    {
      key: "order_notice",
      value: { value: "অর্ডার করার আগে সঠিক UID / লিংক যাচাই করে নিন।" },
      is_public: true,
      updated_at: now,
    },
    { key: "maintenance_mode", value: { enabled: false, message: "" }, is_public: true, updated_at: now },
    {
      key: "copyright_company_name",
      value: { value: "SMFTA SHOP" },
      is_public: true,
      updated_at: now,
    },
    {
      key: "copyright_text",
      value: { value: "© 2026 SMFTA SHOP. All rights reserved. Unauthorized copying or reproduction is prohibited." },
      is_public: true,
      updated_at: now,
    },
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
    version: 2,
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
          code: "SMFTA10",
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
      ai_api_keys: [],
      ai_internal_instructions: [],
      ai_chats: [],
      admin_assistant_audit: [],
      admin_mode_attempts: [],
      rate_limit_logs: [],
      ai_settings: [],
      ai_permissions: DEFAULT_AI_PERMISSIONS.map((p) => ({
        ...p,
        enabled: true,
        requires_confirmation: false,
        updated_at: now,
      })),
      ai_permission_audit: [],
      ai_knowledge: [],
      ai_knowledge_docs: [],
      live_domains: [],
      partners: [],
      partner_api_logs: [],
      partner_wallet_transactions: [],
      partner_webhook_deliveries: [],
      database_shards: [],
      db_shards: [],
      device_bans: [],
      admin_login_attempts: [],
      crypto_wallets: [],
      inventory_logs: [],
    },
    authUsers: {},
  };
}

type GlobalAppDbState = {
  store: DbStore | null;
  filePath: string | null;
  mtimeMs: number;
  firestoreBootSyncStarted: boolean;
  supabaseHydratePromise: Promise<void> | null;
  supabaseHydratedOnce: boolean;
  supabaseSyncTimer: ReturnType<typeof setTimeout> | null;
  lastSupabaseSyncAt: string | null;
  lastSupabaseSyncOk: boolean | null;
  lastSupabaseSyncError: string | null;
  lastSupabaseSyncedTables: number;
};

const appDbGlobal = globalThis as unknown as {
  __smftaAppDbState?: GlobalAppDbState;
};

function getAppDbState(): GlobalAppDbState {
  if (!appDbGlobal.__smftaAppDbState) {
    appDbGlobal.__smftaAppDbState = {
      store: null,
      filePath: null,
      mtimeMs: 0,
      firestoreBootSyncStarted: false,
      supabaseHydratePromise: null,
      supabaseHydratedOnce: false,
      supabaseSyncTimer: null,
      lastSupabaseSyncAt: null,
      lastSupabaseSyncOk: null,
      lastSupabaseSyncError: null,
      lastSupabaseSyncedTables: 0,
    };
  }
  return appDbGlobal.__smftaAppDbState;
}

function getDbFilePath(): string {
  const override = process.env.JINESHOP_DB_FILE?.trim();
  return assertSafeDbPath(override || DB_FILE);
}

export function resetAppDbCacheForTest(): void {
  const state = getAppDbState();
  state.store = null;
  state.filePath = null;
  state.mtimeMs = 0;
  state.supabaseHydratedOnce = false;
  state.supabaseHydratePromise = null;
}

export function getActivePrimarySupabaseConfig(): PrimarySupabaseConfig | null {
  const store = loadStore();
  return resolvePrimarySupabaseConfigFromRows(store.tables.db_shards ?? []);
}

export function getSupabaseSyncMeta() {
  const state = getAppDbState();
  return {
    lastSyncAt: state.lastSupabaseSyncAt,
    lastSyncOk: state.lastSupabaseSyncOk,
    lastSyncError: state.lastSupabaseSyncError,
    lastSyncedTables: state.lastSupabaseSyncedTables,
    hydratedFromSupabase: state.supabaseHydratedOnce,
  };
}

export async function syncStoreToPrimarySupabase(
  tableNames?: string[],
): Promise<{ ok: boolean; syncedTables: number; totalRows: number; error?: string }> {
  const state = getAppDbState();
  const store = loadStore();
  const cfg = resolvePrimarySupabaseConfigFromRows(store.tables.db_shards ?? []);
  if (!cfg) {
    return { ok: false, syncedTables: 0, totalRows: 0, error: "Primary Supabase is not configured." };
  }

  const targetTables =
    tableNames && tableNames.length > 0
      ? tableNames
      : Object.keys(store.tables);

  const entries: Array<{ table_name: string; rows: unknown }> = [];
  let totalRows = 0;

  for (const name of targetTables) {
    const rows = store.tables[name];
    if (!Array.isArray(rows)) continue;
    totalRows += rows.length;
    entries.push({ table_name: name, rows });
  }
  if (!tableNames || tableNames.length === 0) {
    entries.push({ table_name: "__auth_users__", rows: store.authUsers ?? {} });
  }

  const res = await pushTablesToSupabase(cfg, entries);
  state.lastSupabaseSyncAt = new Date().toISOString();
  state.lastSupabaseSyncOk = res.ok;
  state.lastSupabaseSyncError = res.ok ? null : (res.error ?? "Sync failed");
  state.lastSupabaseSyncedTables = res.syncedTables;
  return { ...res, totalRows };
}

export async function hydrateStoreFromPrimarySupabase(): Promise<{
  ok: boolean;
  tableCount: number;
  error?: string;
}> {
  const state = getAppDbState();
  const store = loadStore();
  const cfg = resolvePrimarySupabaseConfigFromRows(store.tables.db_shards ?? []);
  if (!cfg) {
    return { ok: false, tableCount: 0, error: "Primary Supabase is not configured." };
  }
  const pulled = await pullStoreFromSupabase(cfg);
  if (!pulled.ok) {
    return { ok: false, tableCount: 0, error: pulled.error };
  }

  const merged = mergePulledSupabaseTables(store.tables, pulled.tables);
  store.tables = merged.mergedTables;
  if (pulled.authUsers && Object.keys(pulled.authUsers).length > 0) {
    store.authUsers = { ...(store.authUsers ?? {}), ...pulled.authUsers };
  }

  migrateStoreInPlace(store);
  persistStore(store, { skipSupabaseSync: true });
  state.supabaseHydratedOnce = true;

  // If Supabase is brand new / has no catalog yet, auto-push existing products, categories,
  // variants, sliders, and settings so nothing is lost when moving to Supabase.
  if (merged.shouldAutoSeedRemote) {
    await pushFullStoreToPrimarySupabase(cfg).catch((err) => {
      console.error("[app-db] Initial auto-seed push to Supabase failed:", err);
    });
  }

  return { ok: true, tableCount: merged.appliedCount };
}

export async function ensureSupabaseColdStartHydrated(): Promise<void> {
  if (process.env.VITEST || process.env.NODE_TEST_CONTEXT) return;
  const state = getAppDbState();
  if (state.supabaseHydratedOnce) return;
  if (state.supabaseHydratePromise) return state.supabaseHydratePromise;

  const cfg = getActivePrimarySupabaseConfig();
  if (!cfg) {
    state.supabaseHydratedOnce = true;
    return;
  }

  state.supabaseHydratePromise = hydrateStoreFromPrimarySupabase()
    .then(() => {
      state.supabaseHydratedOnce = true;
    })
    .catch((err) => {
      console.error("[app-db] Supabase cold-start hydration skipped:", err);
      state.supabaseHydratedOnce = true;
    })
    .finally(() => {
      state.supabaseHydratePromise = null;
    });

  return state.supabaseHydratePromise;
}

function scheduleSupabaseAutoSync(): void {
  if (process.env.VITEST || process.env.NODE_TEST_CONTEXT) return;
  const state = getAppDbState();
  const cfg = state.store
    ? resolvePrimarySupabaseConfigFromRows(state.store.tables.db_shards ?? [])
    : null;
  if (!cfg) return;

  if (state.supabaseSyncTimer) {
    clearTimeout(state.supabaseSyncTimer);
  }
  const delayMs = process.env.VERCEL === "1" ? 50 : 600;
  state.supabaseSyncTimer = setTimeout(() => {
    state.supabaseSyncTimer = null;
    void syncStoreToPrimarySupabase().catch((err) => {
      console.error("[app-db] Auto Supabase sync error:", err);
    });
  }, delayMs);
}

function recordInitialMigrationAudit(store: DbStore): void {
  const state = getAppDbState();
  const backupRes = ensurePreFirebaseMigrationBackup(store);
  if (!Array.isArray(store.tables.import_history)) {
    store.tables.import_history = [];
  }
  const migrationId = "migration-firebase-firestore-v1";
  if (!store.tables.import_history.some((x) => x.id === migrationId)) {
    const totalRows = Object.values(store.tables).reduce(
      (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
      0,
    );
    store.tables.import_history.unshift({
      id: migrationId,
      import_type: "firebase_firestore_migration",
      status: "completed",
      records_processed: totalRows,
      backup_path: backupRes.backupPath,
      created_at: new Date().toISOString(),
    });
  }
  if (!state.firestoreBootSyncStarted && !process.env.VITEST && !process.env.NODE_TEST_CONTEXT) {
    state.firestoreBootSyncStarted = true;
    const hasPrimarySupabase = Boolean(resolvePrimarySupabaseConfigFromRows(store.tables.db_shards ?? []));
    if (hasPrimarySupabase) {
      void ensureSupabaseColdStartHydrated();
    } else {
      void pullPublicCollectionsFromFirestore().then((remoteCols) => {
        const current = getAppDbState().store;
        if (!current) return;
        for (const [colName, remoteRows] of Object.entries(remoteCols)) {
          if (remoteRows.length > 0 && (current.tables[colName]?.length ?? 0) === 0) {
            current.tables[colName] = remoteRows;
          }
        }
      });
    }
  }
}

function loadStore(): DbStore {
  const state = getAppDbState();
  const file = getDbFilePath();

  if (state.store && state.filePath === file) {
    try {
      if (fs.existsSync(file)) {
        const diskMtime = fs.statSync(file).mtimeMs;
        if (diskMtime <= state.mtimeMs) {
          return state.store;
        }
      } else {
        return state.store;
      }
    } catch {
      return state.store;
    }
  }

  try {
    if (fs.existsSync(file)) {
      const stat = fs.statSync(file);
      const raw = fs.readFileSync(file, "utf8");
      const parsed = JSON.parse(raw) as DbStore;
      if (parsed && typeof parsed === "object" && parsed.tables) {
        state.store = parsed;
        state.filePath = file;
        state.mtimeMs = stat.mtimeMs;
        if (!state.store.authUsers) state.store.authUsers = {};
        const migrated = migrateStoreInPlace(state.store);
        recordInitialMigrationAudit(state.store);
        if (migrated) {
          persistStore(state.store, { skipSupabaseSync: true });
        }
        return state.store;
      }
    }
  } catch (err) {
    console.error("[app-db] Failed to load persisted DB, seeding fresh store:", err);
  }
  state.store = buildInitialSeed();
  state.filePath = file;
  migrateStoreInPlace(state.store);
  recordInitialMigrationAudit(state.store);
  persistStore(state.store, { skipSupabaseSync: true });
  return state.store;
}

function persistStore(store: DbStore, opts?: { skipSupabaseSync?: boolean }): void {
  try {
    const state = getAppDbState();
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const file = getDbFilePath();
    const tmp = assertSafeDbPath(`${file}.${process.pid}.${Date.now()}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), "utf8");
    fs.renameSync(tmp, file);
    state.store = store;
    state.filePath = file;
    try {
      state.mtimeMs = fs.statSync(file).mtimeMs;
    } catch {
      state.mtimeMs = Date.now();
    }
  } catch (err) {
    console.error("[app-db] Persist failed:", err);
  }
  if (!opts?.skipSupabaseSync) {
    scheduleSupabaseAutoSync();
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
  const state = getAppDbState();
  if (state.store) persistStore(state.store);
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
  const wantShards = /db_shards\s*\(/.test(cols);
  const wantRedeemCodes = /redeem_codes\s*\(/.test(cols);
  if (!wantCategories && !wantProfiles && !wantOrder && !wantShards && !wantRedeemCodes) {
    return rows.map((r) => hydrateServerRowFromStorage(table, { ...r }));
  }

  const catList = wantCategories ? getTableRows("categories") : [];
  const catById = new Map(catList.map((c) => [c.id, c]));
  const catBySlug = new Map(catList.map((c) => [c.slug, c]));

  const profList = wantProfiles ? getTableRows("profiles") : [];
  const profById = new Map(profList.map((p) => [p.id, p]));

  const orderList = wantOrder ? getTableRows("orders") : [];
  const orderById = new Map(orderList.map((o) => [o.id, o]));

  const shardList = wantShards ? getTableRows("db_shards") : [];
  const shardById = new Map(shardList.map((s) => [s.id, s]));

  const redeemList = wantRedeemCodes ? getTableRows("redeem_codes") : [];
  const redeemById = new Map(redeemList.map((rc) => [rc.id, rc]));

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
    if (wantShards) {
      const sh = r.shard_id ? shardById.get(r.shard_id) ?? null : null;
      out.db_shards = sh
        ? { id: sh.id, name: sh.name, supabase_url: sh.supabase_url, service_key: sh.service_key }
        : null;
    }
    if (wantRedeemCodes) {
      const rc = r.code_id ? redeemById.get(r.code_id) ?? null : null;
      out.redeem_codes = rc ? { code: rc.code } : null;
    }
    return hydrateServerRowFromStorage(table, out);
  });
}

function sanitizeRowForStorage(input: DbRow, table?: string): DbRow {
  const out: DbRow = {};
  for (const [k, v] of Object.entries(input)) {
    if (FORBIDDEN_KEYS.has(k) || v === undefined) continue;
    out[k] = v;
  }
  if (table === "ai_api_keys") {
    const plainCandidate = String(out.api_key_plain || out.api_key || "").trim();
    if (plainCandidate && !plainCandidate.startsWith("enc:v1:")) {
      const { encrypted, fingerprint } = encryptApiKeyForStorage(plainCandidate);
      out.api_key_encrypted = encrypted;
      out.key_fingerprint = fingerprint;
      out.api_key = encrypted;
    }
    delete out.api_key_plain;
  }
  return out;
}

function mirrorStructuredCollections(table: string, mutatedRows: DbRow[]): void {
  const store = loadStore();
  if (table === "activity_log" || table === "activity_logs") {
    store.tables["admin_activity_logs"] = [...getTableRows("activity_log")];
    void syncRowsToFirestore("admin_activity_logs", mutatedRows);
  }
  if (table === "admin_assistant_audit") {
    store.tables["ai_audit_logs"] = [...getTableRows("admin_assistant_audit")];
    void syncRowsToFirestore("ai_audit_logs", mutatedRows);
  }
  if (table === "ai_chats") {
    const convs = getTableRows("ai_conversations");
    const msgs = getTableRows("ai_messages");
    for (const chat of mutatedRows) {
      if (!chat?.id) continue;
      const scope = chat.ai_scope === "admin" ? "admin" : "website";
      const convRow: DbRow = {
        id: chat.id,
        user_id: chat.user_id,
        ai_scope: scope,
        title: chat.title || "Conversation",
        model: chat.last_model || chat.model || "gemini-3-flash-preview",
        provider: chat.last_provider || chat.provider || "google",
        created_at: chat.created_at || new Date().toISOString(),
        updated_at: chat.updated_at || new Date().toISOString(),
      };
      const cIdx = convs.findIndex((c) => c.id === chat.id);
      if (cIdx >= 0) convs[cIdx] = { ...convs[cIdx], ...convRow };
      else convs.unshift(convRow);
      void syncRowsToFirestore("ai_conversations", [convRow]);

      if (Array.isArray(chat.messages)) {
        const chatMsgs: DbRow[] = chat.messages.map((m: any, idx: number) => ({
          id: m.id || `${chat.id}-msg-${idx + 1}`,
          conversation_id: chat.id,
          user_id: chat.user_id,
          ai_scope: scope,
          role: m.role || "assistant",
          content: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""),
          model: m.model || convRow.model,
          tool_executions: Array.isArray(m.tool_executions) ? m.tool_executions : [],
          created_at: m.ts || m.created_at || convRow.updated_at,
        }));
        const filtered = msgs.filter((x) => x.conversation_id !== chat.id);
        store.tables["ai_messages"] = [...chatMsgs, ...filtered];
        void syncRowsToFirestore("ai_messages", chatMsgs);
      }
    }
  }
  void syncRowsToFirestore(table, mutatedRows);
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
      } else if (actor.authenticated && actor.userId && (table in CUSTOMER_OWNED_TABLES || table === "support_ticket_messages")) {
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
      if (table === "support_ticket_messages") {
        if (spec.action !== "insert") {
          return { data: null, error: { message: "Permission denied", code: "403" }, count: null };
        }
      } else {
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
  }

  const rows = getTableRows(table);
  const filters: QueryFilter[] = [...(spec.filters ?? [])];

  // Scope customer queries to their own rows
  if (!actor.isAdmin && !PUBLIC_READ_TABLES.has(table)) {
    if (table in CUSTOMER_OWNED_TABLES) {
      const ownerCol = CUSTOMER_OWNED_TABLES[table]!.ownerCol;
      filters.push({ op: "eq", col: ownerCol, val: actor.userId });
    } else if (table === "support_ticket_messages") {
      const ownTicketIds = getTableRows("support_tickets")
        .filter((t) => t.user_id === actor.userId)
        .map((t) => t.id);
      filters.push({ op: "in", col: "ticket_id", val: ownTicketIds });
    }
  }

  if (spec.action === "select") {
    let matched = rows.filter((r) => {
      if (!actor.isAdmin && (table === "app_config" || table === "app_settings")) {
        if (r.is_public === false || isPrivateAppConfigKey(r.key)) return false;
      }
      return filters.every((f) => matchesSingleFilter(r, f));
    });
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
      const clean = sanitizeRowForStorage(raw, table);
      if (!actor.isAdmin && table === "support_ticket_messages") {
        const ownsTicket = getTableRows("support_tickets").some(
          (t) => t.id === clean.ticket_id && t.user_id === actor.userId,
        );
        if (!ownsTicket) {
          return {
            data: null,
            error: { message: "Permission denied", code: "403" },
            count: null,
          };
        }
        clean.sender_id = actor.userId;
        clean.sender_role = "customer";
      } else if (!actor.isAdmin && table in CUSTOMER_OWNED_TABLES) {
        const ownerCol = CUSTOMER_OWNED_TABLES[table]!.ownerCol;
        clean[ownerCol] = actor.userId;
        if (table === "orders") {
          if (String(clean.payment_method ?? "").trim().toLowerCase() === "wallet pay") {
            return {
              data: null,
              error: { message: "Wallet Pay orders must be placed via verified checkout.", code: "403" },
              count: null,
            };
          }
          clean.status = "pending";
          clean.payment_status = "unpaid";
        }
        if (table === "wallet_topups") {
          clean.status = "pending";
        }
      }
      if (!clean.id && table !== "app_config" && table !== "app_settings") {
        clean.id = randomUUID();
      }
      if (!clean.created_at) clean.created_at = now;
      clean.updated_at = now;
      if (table === "payment_verification_logs" && !clean.trx_key) {
        const rawTrx = clean.customer_submitted_trx_id || clean.sms_trx_id || "";
        clean.trx_key = String(rawTrx).replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
      }
      if ((table === "payment_sms_inbox" || table === "wallet_topups") && !clean.trx_key && clean.trx_id) {
        clean.trx_key = String(clean.trx_id).replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
      }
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
    mirrorStructuredCollections(table, inserted);
    const hydrated = hydrateRelations(table, inserted, spec.columns);
    if (spec.single || spec.maybeSingle) {
      return { data: hydrated[0] ?? null, error: null, count: inserted.length };
    }
    return { data: hydrated, error: null, count: inserted.length };
  }

  if (spec.action === "upsert") {
    const items = Array.isArray(spec.payload) ? spec.payload : spec.payload ? [spec.payload] : [];
    const defaultConflict = table === "app_config" || table === "app_settings" ? "key" : "id";
    const conflictCols = (spec.onConflict || defaultConflict)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const now = new Date().toISOString();
    const out: DbRow[] = [];
    for (const raw of items) {
      const clean = sanitizeRowForStorage(raw, table);
      clean.updated_at = now;
      const idx = rows.findIndex((r) =>
        conflictCols.every((c) => clean[c] !== undefined && r[c] === clean[c]),
      );
      if (idx >= 0) {
        rows[idx] = { ...rows[idx], ...clean };
        out.push({ ...rows[idx] });
      } else {
        if (!clean.id && table !== "app_config" && table !== "app_settings") clean.id = randomUUID();
        if (!clean.created_at) clean.created_at = now;
        rows.unshift(clean);
        out.push({ ...clean });
      }
    }
    if (table === "payment_methods") {
      loadStore().tables["payment_gateways"] = rows.map((r) => ({ ...r }));
    } else if (table === "payment_gateways") {
      loadStore().tables["payment_methods"] = rows.map((r) => ({ ...r }));
    }
    saveStoreNow();
    mirrorStructuredCollections(table, out);
    const hydrated = hydrateRelations(table, out, spec.columns);
    if (spec.single || spec.maybeSingle) {
      return { data: hydrated[0] ?? null, error: null, count: out.length };
    }
    return { data: hydrated, error: null, count: out.length };
  }

  if (spec.action === "update") {
    const rawPatch = sanitizeRowForStorage((spec.payload as DbRow) ?? {}, table);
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
    mirrorStructuredCollections(table, updated);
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
    void deleteRowsFromFirestore(table, deleted);
    if (table === "ai_chats") {
      for (const d of deleted) {
        if (d?.id) {
          loadStore().tables["ai_conversations"] = getTableRows("ai_conversations").filter(
            (c) => c.id !== d.id,
          );
          loadStore().tables["ai_messages"] = getTableRows("ai_messages").filter(
            (m) => m.conversation_id !== d.id,
          );
        }
      }
      saveStoreNow();
    }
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
    getTableRows("inventory_movements").unshift({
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
    row.matched_sms = String(args._sms ?? "Approved in SMFTA SHOP admin");
    const amount = Number(row.amount ?? 0);
    const profiles = getTableRows("profiles");
    const prof = profiles.find((p) => p.id === row.user_id);
    if (prof) {
      prof.balance = Number(prof.balance ?? 0) + amount;
      prof.updated_at = now;
    }
    const newBalance = prof?.balance ?? 0;
    getTableRows("wallet_transactions").unshift({
      id: randomUUID(),
      user_id: row.user_id,
      amount,
      type: "credit",
      description: `Wallet top-up approved (${row.method || "Manual"})`,
      created_at: now,
    });
    saveStoreNow();
    return { data: { ok: true, amount, balance: newBalance, new_balance: newBalance }, error: null };
  }

  if (fn === "decrement_product_stock") {
    const slug = String(args.p_product_slug ?? args.product_slug ?? "").trim();
    const reason = String(args.p_reason ?? "Order verified");
    if (!slug) return { data: null, error: null };
    const prod = getTableRows("products").find((p) => p.slug === slug);
    if (!prod) return { data: null, error: null };
    const cur = Number(prod.stock ?? 0);
    const next = Math.max(0, cur - 1);
    if (next !== cur) {
      prod.stock = next;
      prod.updated_at = now;
      getTableRows("inventory_movements").unshift({
        id: randomUUID(),
        product_id: prod.id,
        change: -1,
        resulting_stock: next,
        reason,
        actor_id: actor.userId,
        created_at: now,
      });
      saveStoreNow();
    }
    return { data: { ok: true, stock: next }, error: null };
  }

  if (fn === "try_credit_wallet_topup") {
    if (!actor.isAdmin) {
      return { data: null, error: { message: "Admin access required" } };
    }
    const trxKey = String(args._trx_key ?? "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .toUpperCase();
    if (!trxKey) return { data: { matched: false, reason: "no_trx_key" }, error: null };
    const norm = (v: unknown) => String(v ?? "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    const topup = getTableRows("wallet_topups").find(
      (t) => t.status === "pending" && (norm(t.trx_key) === trxKey || norm(t.trx_id) === trxKey),
    );
    if (!topup) return { data: { matched: false, reason: "no_pending_topup" }, error: null };
    const sms = getTableRows("payment_sms_inbox").find(
      (s) => !s.consumed_at && (norm(s.trx_key) === trxKey || norm(s.trx_id) === trxKey),
    );
    if (!sms) return { data: { matched: false, reason: "sms_not_found" }, error: null };
    const expected = Number(topup.amount ?? 0);
    const got = sms.amount == null ? null : Number(sms.amount);
    if (got == null || Math.abs(expected - got) > 0.5) {
      topup.status = "manual_review";
      topup.updated_at = now;
      saveStoreNow();
      return {
        data: { matched: true, status: "manual_review", reason: "amount_mismatch" },
        error: null,
      };
    }
    topup.status = "approved";
    topup.approved_at = now;
    topup.matched_sms = String(sms.raw_sms_text ?? "Auto-matched via SMS");
    topup.updated_at = now;
    sms.consumed_at = now;
    const prof = getTableRows("profiles").find((p) => p.id === topup.user_id);
    if (prof) {
      prof.balance = Number(prof.balance ?? 0) + expected;
      prof.updated_at = now;
    }
    getTableRows("wallet_transactions").unshift({
      id: randomUUID(),
      user_id: topup.user_id,
      amount: expected,
      type: "credit",
      description: `Wallet top-up auto-verified (${topup.method || "SMS"})`,
      created_at: now,
    });
    saveStoreNow();
    return { data: { matched: true, status: "approved", reason: "auto_verified" }, error: null };
  }

  if (fn === "partner_wallet_debit") {
    if (!actor.isAdmin) {
      return { data: null, error: { message: "Admin access required" } };
    }
    const partnerId = String(args._partner_id ?? "");
    const amount = Number(args._amount ?? 0);
    const reference = args._reference ? String(args._reference) : null;
    if (!partnerId || !Number.isFinite(amount) || amount < 0) {
      return { data: null, error: { message: "Invalid debit arguments" } };
    }
    const partner = getTableRows("partners").find((p) => p.id === partnerId);
    if (!partner) return { data: null, error: { message: "partner_not_found" } };
    const cur = Number(partner.wallet_balance ?? 0);
    if (cur < amount) {
      return { data: null, error: { message: "insufficient_balance" } };
    }
    const nextBalance = Math.round((cur - amount) * 100) / 100;
    partner.wallet_balance = nextBalance;
    partner.updated_at = now;
    getTableRows("partner_wallet_transactions").unshift({
      id: randomUUID(),
      partner_id: partnerId,
      kind: "debit",
      amount,
      balance_after: nextBalance,
      reference,
      note: "Partner API order debit",
      created_at: now,
    });
    saveStoreNow();
    return { data: { ok: true, balance: nextBalance }, error: null };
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

  if (fn === "validate_coupon") {
    const code = String(args.p_code ?? args.code ?? "").trim().toUpperCase();
    const amount = Number(args.p_amount ?? args.amount ?? 0);
    if (!code) return { data: { valid: false, reason: "empty" }, error: null };
    const coupon = getTableRows("coupons").find(
      (c) => String(c.code ?? "").trim().toUpperCase() === code,
    );
    if (!coupon) return { data: { valid: false, reason: "not_found" }, error: null };
    if (coupon.is_active === false || (coupon.status && coupon.status !== "active")) {
      return { data: { valid: false, reason: "inactive" }, error: null };
    }
    const nowMs = Date.now();
    if (coupon.starts_at && new Date(coupon.starts_at).getTime() > nowMs) {
      return { data: { valid: false, reason: "not_started" }, error: null };
    }
    if (coupon.expires_at && new Date(coupon.expires_at).getTime() < nowMs) {
      return { data: { valid: false, reason: "expired" }, error: null };
    }
    const maxUses = coupon.usage_limit ?? coupon.max_uses ?? null;
    const usedCount = Number(coupon.usage_count ?? coupon.used_count ?? 0);
    if (maxUses != null && usedCount >= Number(maxUses)) {
      return { data: { valid: false, reason: "usage_limit" }, error: null };
    }
    const minOrder = Number(coupon.min_order_amount ?? coupon.min_order ?? 0);
    if (minOrder > 0 && amount < minOrder) {
      return { data: { valid: false, reason: "min_order", min_order_amount: minOrder }, error: null };
    }
    const dtype: "percent" | "fixed" = coupon.discount_type === "fixed" ? "fixed" : "percent";
    const dval = Number(coupon.discount_value ?? 0);
    const rawDiscount = dtype === "percent" ? (amount * dval) / 100 : dval;
    const discountAmount = Math.max(0, Math.min(amount, Math.round(rawDiscount * 100) / 100));
    return {
      data: {
        valid: true,
        code: String(coupon.code).toUpperCase(),
        discount_type: dtype,
        discount_value: dval,
        discount_amount: discountAmount,
        min_order_amount: minOrder || undefined,
      },
      error: null,
    };
  }

  if (fn === "validate_redeem_discount") {
    if (!actor.authenticated || !actor.userId) {
      return { data: { valid: false, reason: "not_authenticated" }, error: null };
    }
    const code = String(args.p_code ?? args.code ?? "").trim().toUpperCase();
    const amount = Number(args.p_amount ?? args.amount ?? 0);
    if (!code) return { data: { valid: false, reason: "empty" }, error: null };
    const row = getTableRows("redeem_codes").find(
      (r) => String(r.code ?? "").trim().toUpperCase() === code,
    );
    if (!row) return { data: { valid: false, reason: "not_found" }, error: null };
    if (row.status && row.status !== "active") {
      return { data: { valid: false, reason: "inactive" }, error: null };
    }
    const parsed = parseRedeemValue(String(row.value ?? ""));
    if (parsed.kind === "unknown") return { data: { valid: false, reason: "invalid_value" }, error: null };
    if (parsed.kind !== "discount") return { data: { valid: false, reason: "not_discount" }, error: null };
    if (row.usage_limit != null && Number(row.used_count ?? 0) >= Number(row.usage_limit)) {
      return { data: { valid: false, reason: "usage_limit" }, error: null };
    }
    const already = getTableRows("redeem_code_redemptions").some(
      (r) => r.code_id === row.id && r.user_id === actor.userId,
    );
    if (already) return { data: { valid: false, reason: "already_redeemed" }, error: null };
    const discountAmount = Math.max(0, Math.min(amount, Math.round(((amount * parsed.percent) / 100) * 100) / 100));
    return {
      data: {
        valid: true,
        code: String(row.code).toUpperCase(),
        discount_type: "percent",
        discount_value: parsed.percent,
        discount_amount: discountAmount,
      },
      error: null,
    };
  }

  if (fn === "create_user_order") {
    if (!actor.authenticated || !actor.userId) {
      return { data: null, error: { message: "not_authenticated" } };
    }
    const productSlug = String(args.p_product_slug ?? "").trim();
    const packageLabel = String(args.p_package_label ?? "").trim();
    const accountLink = String(args.p_account_link ?? "").trim();
    const paymentMethod = String(args.p_payment_method ?? "").trim();
    const rawTrx = args.p_trx_id ? String(args.p_trx_id).trim() : "";
    const couponCode = args.p_coupon_code ? String(args.p_coupon_code).trim().toUpperCase() : "";
    const redeemCode = args.p_redeem_code ? String(args.p_redeem_code).trim().toUpperCase() : "";

    if (!productSlug || !packageLabel || !accountLink || !paymentMethod || accountLink.length > 500) {
      return { data: null, error: { message: "invalid_input" } };
    }
    const product = getTableRows("products").find(
      (p) => p.slug === productSlug && !p.deleted_at,
    );
    if (!product) return { data: null, error: { message: "unknown_product" } };
    if (product.status === "out_of_stock" || (typeof product.stock === "number" && product.stock <= 0)) {
      return { data: null, error: { message: "out_of_stock" } };
    }

    const packages = Array.isArray(product.packages) ? product.packages : [];
    const pkg = packages.find(
      (p: any) => String(p?.label ?? "").trim().toLowerCase() === packageLabel.toLowerCase(),
    );
    if (!pkg) return { data: null, error: { message: "unknown_package" } };

    const discountPct = Number(product.discount_percent ?? product.discount ?? 0);
    const rawPkgPrice = Number(pkg.price ?? 0);
    if (!Number.isFinite(rawPkgPrice) || rawPkgPrice < 0) {
      return { data: null, error: { message: "invalid_price" } };
    }
    const basePrice =
      discountPct > 0
        ? Math.max(1, Math.round(rawPkgPrice * (1 - discountPct / 100)))
        : rawPkgPrice;

    let couponDiscount = 0;
    let appliedCouponRow: DbRow | null = null;
    if (couponCode) {
      const cCheck = executeDbRpc("validate_coupon", { p_code: couponCode, p_amount: basePrice }, actor);
      if (!cCheck.data?.valid) {
        return { data: null, error: { message: "invalid_coupon" } };
      }
      couponDiscount = Number(cCheck.data.discount_amount ?? 0);
      appliedCouponRow = getTableRows("coupons").find(
        (c) => String(c.code ?? "").trim().toUpperCase() === couponCode,
      ) ?? null;
    }

    let redeemDiscount = 0;
    let appliedRedeemRow: DbRow | null = null;
    if (redeemCode) {
      const rCheck = executeDbRpc(
        "validate_redeem_discount",
        { p_code: redeemCode, p_amount: Math.max(0, basePrice - couponDiscount) },
        actor,
      );
      if (!rCheck.data?.valid) {
        const rsn = String(rCheck.data?.reason ?? "");
        return { data: null, error: { message: rsn === "already_redeemed" ? "already_redeemed" : "invalid_redeem" } };
      }
      redeemDiscount = Number(rCheck.data.discount_amount ?? 0);
      appliedRedeemRow = getTableRows("redeem_codes").find(
        (r) => String(r.code ?? "").trim().toUpperCase() === redeemCode,
      ) ?? null;
    }

    const finalPrice = Math.max(0, Math.round((basePrice - couponDiscount - redeemDiscount) * 100) / 100);
    const isWallet = paymentMethod.toLowerCase() === "wallet pay";
    const norm = (v: unknown) => String(v ?? "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    let cleanTrxKey = "";

    if (!isWallet) {
      cleanTrxKey = norm(rawTrx);
      if (finalPrice > 0) {
        if (!rawTrx) return { data: null, error: { message: "trx_required" } };
        if (cleanTrxKey.length < 6) return { data: null, error: { message: "invalid_trx" } };
        const dupOrder = getTableRows("orders").some(
          (o) => o.trx_id && norm(o.trx_id) === cleanTrxKey,
        );
        const dupTopup = getTableRows("wallet_topups").some(
          (t) => (t.trx_key && norm(t.trx_key) === cleanTrxKey) || (t.trx_id && norm(t.trx_id) === cleanTrxKey),
        );
        if (dupOrder || dupTopup) return { data: null, error: { message: "duplicate_trx" } };
      }
    } else if (finalPrice > 0) {
      const prof = getTableRows("profiles").find((p) => p.id === actor.userId);
      if (!prof || Number(prof.balance ?? 0) < finalPrice) {
        return { data: null, error: { message: "Insufficient wallet balance" } };
      }
      prof.balance = Math.round((Number(prof.balance ?? 0) - finalPrice) * 100) / 100;
      prof.updated_at = now;
      getTableRows("wallet_transactions").unshift({
        id: randomUUID(),
        user_id: actor.userId,
        amount: -finalPrice,
        type: "debit",
        balance_after: prof.balance,
        description: `Order payment: ${product.name} (${pkg.label})`,
        created_at: now,
      });
    }

    const orderId = randomUUID();
    const prof = getTableRows("profiles").find((p) => p.id === actor.userId);
    const orderRow: DbRow = {
      id: orderId,
      user_id: actor.userId,
      customer_name: prof?.name ?? prof?.full_name ?? actor.email ?? "Customer",
      product_id: product.id,
      product_slug: product.slug,
      product_name: `${product.name} — ${pkg.label}`,
      package_label: pkg.label,
      link: accountLink,
      account_link: accountLink,
      price: finalPrice,
      amount: finalPrice,
      original_price: basePrice,
      coupon_code: appliedCouponRow ? couponCode : null,
      coupon_discount: couponDiscount,
      redeem_code: appliedRedeemRow ? redeemCode : null,
      redeem_discount: redeemDiscount,
      payment_method: paymentMethod,
      trx_id: isWallet ? null : rawTrx || null,
      trx_key: cleanTrxKey || null,
      status: isWallet || finalPrice === 0 ? "processing" : "pending",
      payment_status: isWallet || finalPrice === 0 ? "verified" : "unpaid",
      created_at: now,
      updated_at: now,
    };
    getTableRows("orders").unshift(orderRow);

    if (appliedCouponRow) {
      appliedCouponRow.usage_count = Number(appliedCouponRow.usage_count ?? appliedCouponRow.used_count ?? 0) + 1;
      appliedCouponRow.used_count = appliedCouponRow.usage_count;
      appliedCouponRow.updated_at = now;
    }
    if (appliedRedeemRow) {
      appliedRedeemRow.used_count = Number(appliedRedeemRow.used_count ?? 0) + 1;
      appliedRedeemRow.updated_at = now;
      getTableRows("redeem_code_redemptions").unshift({
        id: randomUUID(),
        code_id: appliedRedeemRow.id,
        user_id: actor.userId,
        kind: "discount",
        amount: redeemDiscount,
        percent: Number(parseRedeemValue(String(appliedRedeemRow.value ?? ""))["percent" as never] ?? 0) || null,
        order_id: orderId,
        created_at: now,
      });
    }
    if (typeof product.stock === "number" && product.stock > 0) {
      product.stock = product.stock - 1;
      product.updated_at = now;
      getTableRows("inventory_movements").unshift({
        id: randomUUID(),
        product_id: product.id,
        change: -1,
        resulting_stock: product.stock,
        reason: `Order #${orderId.slice(0, 8)}`,
        actor_id: actor.userId,
        created_at: now,
      });
    }

    saveStoreNow();
    return {
      data: {
        order_id: orderId,
        price: finalPrice,
        created_at: now,
        coupon_discount: couponDiscount,
        redeem_discount: redeemDiscount,
      },
      error: null,
    };
  }

  if (fn === "create_wallet_topup") {
    if (!actor.authenticated || !actor.userId) {
      return { data: null, error: { message: "not_authenticated" } };
    }
    const amount = Number(args.p_amount ?? 0);
    const method = String(args.p_method ?? "").trim();
    const sender = String(args.p_sender ?? "").trim();
    const trxId = String(args.p_trx_id ?? "").trim();
    if (!Number.isFinite(amount) || amount < 50 || amount > 500_000) {
      return { data: null, error: { message: "invalid_amount" } };
    }
    if (!method || !sender || sender.length > 80) {
      return { data: null, error: { message: "invalid_input" } };
    }
    const norm = (v: unknown) => String(v ?? "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    const trxKey = norm(trxId);
    if (trxKey.length < 6) return { data: null, error: { message: "invalid_trx" } };
    const dupOrder = getTableRows("orders").some((o) => o.trx_id && norm(o.trx_id) === trxKey);
    const dupTopup = getTableRows("wallet_topups").some(
      (t) => (t.trx_key && norm(t.trx_key) === trxKey) || (t.trx_id && norm(t.trx_id) === trxKey),
    );
    if (dupOrder || dupTopup) return { data: null, error: { message: "duplicate_trx" } };

    const topupId = randomUUID();
    getTableRows("wallet_topups").unshift({
      id: topupId,
      user_id: actor.userId,
      amount,
      method,
      sender_number: sender,
      trx_id: trxId,
      trx_key: trxKey,
      status: "pending",
      note: null,
      created_at: now,
      updated_at: now,
    });
    saveStoreNow();
    return {
      data: {
        topup_id: topupId,
        order_id: topupId,
        status: "pending",
        reason: null,
      },
      error: null,
    };
  }

  if (fn === "enqueue_external_product_image") {
    if (!actor.isAdmin) {
      return { data: null, error: { message: "Admin access required" } };
    }
    const sourceUrl = String(args.source_url ?? "").trim();
    const productId = String(args.product_id ?? "").trim();
    const productName = String(args.product_name ?? "").trim();
    if (!sourceUrl || (!sourceUrl.startsWith("http://") && !sourceUrl.startsWith("https://"))) {
      return { data: null, error: { message: "একটি বৈধ বাহ্যিক ইমেজ URL দিন (https://...)" } };
    }
    let parsedHost = "";
    try {
      parsedHost = new URL(sourceUrl).hostname.toLowerCase();
    } catch {
      return { data: null, error: { message: "অবৈধ ইমেজ URL ফরম্যাট" } };
    }
    const policies = getTableRows("copyright_policies");
    const blocked = policies.find(
      (p) => p.policy === "blocked" && parsedHost.includes(String(p.domain || "").toLowerCase()),
    );
    if (blocked) {
      return {
        data: null,
        error: {
          message: `এই ডোমেইন (${parsedHost}) কপিরাইট নীতির কারণে ব্লক করা হয়েছে।`,
        },
      };
    }

    const queueId = randomUUID();
    const queueItem: DbRow = {
      id: queueId,
      product_id: productId || null,
      product_name: productName || "Product Image",
      source_url: sourceUrl,
      domain: parsedHost,
      status: "pending",
      storage_path: null,
      firebase_url: null,
      reviewed_by: null,
      reviewed_at: null,
      created_at: now,
      updated_at: now,
    };
    getTableRows("image_approval_queue").unshift(queueItem);
    getTableRows("image_approval_history").unshift({
      id: randomUUID(),
      queue_id: queueId,
      product_id: productId || null,
      product_name: productName || "Product Image",
      source_url: sourceUrl,
      status: "pending",
      action: "enqueued",
      actor_id: actor.userId,
      created_at: now,
    });
    saveStoreNow();
    void syncRowsToFirestore("image_approval_queue", [queueItem]);
    return { data: queueItem, error: null };
  }

  if (fn === "reject_queued_image") {
    if (!actor.isAdmin) {
      return { data: null, error: { message: "Admin access required" } };
    }
    const queueId = String(args.queue_id ?? "").trim();
    const reason = String(args.reason ?? "Rejected by admin").trim();
    const queue = getTableRows("image_approval_queue");
    const item = queue.find((q) => q.id === queueId);
    if (!item) return { data: null, error: { message: "Queue item not found" } };
    item.status = "rejected";
    item.rejection_reason = reason;
    item.reviewed_by = actor.email || actor.userId || "admin";
    item.reviewed_at = now;
    item.updated_at = now;
    const histItem: DbRow = {
      id: randomUUID(),
      queue_id: queueId,
      product_id: item.product_id,
      product_name: item.product_name,
      source_url: item.source_url,
      status: "rejected",
      reason,
      reviewed_by: item.reviewed_by,
      reviewed_at: now,
      created_at: now,
    };
    getTableRows("image_approval_history").unshift(histItem);
    saveStoreNow();
    void syncRowsToFirestore("image_approval_queue", [item]);
    void syncRowsToFirestore("image_approval_history", [histItem]);
    return { data: item, error: null };
  }

  return { data: null, error: null };
}

/**
 * Steps 4–9 of the 9-step Firebase Storage Image Import Workflow:
 * Server-side download -> File type & size validation -> Firebase Storage upload
 * -> Save Storage path & metadata in Firestore -> Update product image URL.
 */
export async function approveQueuedProductImageServer(
  queueId: string,
  actor: AuthActor,
): Promise<{ data: any; error: { message: string } | null }> {
  if (!actor.isAdmin) {
    return { data: null, error: { message: "Admin access required" } };
  }
  const queue = getTableRows("image_approval_queue");
  const item = queue.find((q) => q.id === queueId);
  if (!item) {
    return { data: null, error: { message: "Image approval queue item not found" } };
  }
  if (item.status === "approved" && item.firebase_url) {
    return { data: item, error: null };
  }

  try {
    const resp = await fetch(String(item.source_url), {
      headers: { "User-Agent": "SMFTA-SHOP-Image-Verifier/1.0" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) {
      return {
        data: null,
        error: { message: `External image download failed (HTTP ${resp.status})` },
      };
    }
    const contentType = resp.headers.get("content-type") || "image/webp";
    const arrayBuf = await resp.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);

    const check = validateImageMimeAndSize(contentType, buffer.byteLength);
    if (!check.ok) {
      return { data: null, error: { message: check.error || "Invalid image file" } };
    }

    const extMap: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/gif": "gif",
      "image/avif": "avif",
      "image/svg+xml": "svg",
    };
    const cleanMime = contentType.split(";")[0]!.trim().toLowerCase();
    const ext = extMap[cleanMime] || "webp";
    const prodPrefix = item.product_id ? String(item.product_id) : "catalog";
    const fileName = `${prodPrefix}-${queueId.slice(0, 8)}.${ext}`;

    const uploaded = await storeImageInFirebaseStorageServer({
      bucketName: "products",
      filePath: `products/${fileName}`,
      buffer,
      contentType: cleanMime,
    });
    if (!uploaded.ok || !uploaded.downloadUrl || !uploaded.storagePath) {
      return {
        data: null,
        error: { message: uploaded.error || "Firebase Storage upload failed" },
      };
    }

    const now = new Date().toISOString();
    item.status = "approved";
    item.storage_path = uploaded.storagePath;
    item.firebase_url = uploaded.downloadUrl;
    item.content_type = cleanMime;
    item.size_bytes = uploaded.sizeBytes ?? buffer.byteLength;
    item.reviewed_by = actor.email || actor.userId || "admin";
    item.reviewed_at = now;
    item.updated_at = now;

    const imageMetaRow: DbRow = {
      id: `pimg-${queueId.slice(0, 12)}`,
      product_id: item.product_id || null,
      storage_path: uploaded.storagePath,
      download_url: uploaded.downloadUrl,
      content_type: cleanMime,
      size_bytes: item.size_bytes,
      approved_by: item.reviewed_by,
      created_at: now,
    };
    getTableRows("product_images").unshift(imageMetaRow);

    const historyRow: DbRow = {
      id: randomUUID(),
      queue_id: queueId,
      product_id: item.product_id || null,
      product_name: item.product_name,
      source_url: item.source_url,
      storage_path: uploaded.storagePath,
      firebase_url: uploaded.downloadUrl,
      status: "approved",
      reviewed_by: item.reviewed_by,
      reviewed_at: now,
      created_at: now,
    };
    getTableRows("image_approval_history").unshift(historyRow);

    if (item.product_id) {
      const prod = getTableRows("products").find((p) => p.id === item.product_id);
      if (prod) {
        prod.image = uploaded.downloadUrl;
        prod.image_url = uploaded.downloadUrl;
        prod.storage_path = uploaded.storagePath;
        prod.updated_at = now;
        void syncRowsToFirestore("products", [prod]);
      }
    }

    saveStoreNow();
    void syncRowsToFirestore("image_approval_queue", [item]);
    void syncRowsToFirestore("product_images", [imageMetaRow]);
    void syncRowsToFirestore("image_approval_history", [historyRow]);

    return { data: item, error: null };
  } catch (err) {
    return {
      data: null,
      error: { message: err instanceof Error ? err.message : "Image approval failed" },
    };
  }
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
  if (input.role !== "admin" && isApprovedAdminEmail(email)) {
    return { ok: false, error: "এই ইমেইলটি অ্যাডমিন অ্যাকাউন্টের জন্য সংরক্ষিত। অ্যাডমিন লগইন ব্যবহার করুন।" };
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  const name = (input.name || email.split("@")[0] || "Customer").trim();
  const role: "admin" | "customer" = input.role === "admin" ? "admin" : "customer";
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
  let createdProfile: DbRow | null = null;
  if (!profiles.some((p) => p.id === id)) {
    createdProfile = {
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
    };
    profiles.unshift(createdProfile);
  }
  if (role === "admin") {
    getTableRows("user_roles").unshift({ id: randomUUID(), user_id: id, role: "admin", created_at: now });
    getTableRows("admin_access").unshift({ id: randomUUID(), user_id: id, email, created_at: now });
  }
  saveStoreNow();
  if (createdProfile) {
    void syncRowsToFirestore("profiles", [createdProfile]);
  }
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

export function authGoogleSignIn(input: {
  email: string;
  name?: string | null;
  avatar_url?: string | null;
  google_uid?: string | null;
}): {
  ok: boolean;
  error?: string;
  isNewUser?: boolean;
  user?: { id: string; email: string; name: string; role: "admin" | "customer"; avatar_url?: string | null };
  session?: { access_token: string; expires_at: number };
} {
  const email = String(input.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return { ok: false, error: "Google অ্যাকাউন্ট থেকে ইমেইল পাওয়া যায়নি।" };
  }

  const store = loadStore();
  const profiles = getTableRows("profiles");
  const now = new Date().toISOString();

  // 1. Deduplicate: check existing authUsers by normalized email OR existing profile by email/google_uid
  let record = store.authUsers[email];
  const existingProfile = profiles.find(
    (p) =>
      String(p.email || "").trim().toLowerCase() === email ||
      (input.google_uid && p.google_uid && p.google_uid === input.google_uid) ||
      (record && p.id === record.id),
  );

  if (existingProfile?.banned) {
    return { ok: false, error: "আপনার অ্যাকাউন্টটি সাময়িকভাবে বন্ধ করা হয়েছে।" };
  }

  const isAdminEmail = isApprovedAdminEmail(email);
  const resolvedRole: "admin" | "customer" =
    record?.role === "admin" || isAdminEmail ? "admin" : "customer";
  const resolvedName = (
    input.name?.trim() ||
    record?.name ||
    String(existingProfile?.name || existingProfile?.full_name || "").trim() ||
    email.split("@")[0] ||
    "Customer"
  ).trim();
  const resolvedAvatar = input.avatar_url?.trim() || (existingProfile?.avatar_url as string | null) || null;

  let isNewUser = false;

  if (!record) {
    const id = existingProfile?.id ? String(existingProfile.id) : randomUUID();
    isNewUser = !existingProfile;
    record = {
      id,
      email,
      name: resolvedName,
      phone: (existingProfile?.phone as string | null) || null,
      passwordHash: hashPasswordScrypt(randomUUID() + Date.now()),
      role: resolvedRole,
      created_at: (existingProfile?.created_at as string) || now,
    };
    store.authUsers[email] = record;
  } else {
    if (input.name?.trim() && (!record.name || record.name === email.split("@")[0])) {
      record.name = input.name.trim();
    }
    if (isAdminEmail) {
      record.role = "admin";
    }
  }

  // Ensure exactly ONE profile exists for this user (no duplicates)
  let profileRow = profiles.find(
    (p) => p.id === record!.id || String(p.email || "").trim().toLowerCase() === email,
  );
  if (!profileRow) {
    profileRow = {
      id: record.id,
      name: record.name,
      full_name: record.name,
      email,
      phone: record.phone ?? null,
      balance: 0,
      banned: false,
      avatar_url: resolvedAvatar,
      google_uid: input.google_uid || null,
      auth_provider: "google",
      created_at: now,
      updated_at: now,
    };
    profiles.unshift(profileRow);
  } else {
    // Keep ID consistent with authUsers record
    record.id = String(profileRow.id);
    if (!profileRow.name) profileRow.name = record.name;
    if (!profileRow.full_name) profileRow.full_name = record.name;
    if (!profileRow.email) profileRow.email = email;
    if (resolvedAvatar && !profileRow.avatar_url) profileRow.avatar_url = resolvedAvatar;
    if (input.google_uid) profileRow.google_uid = input.google_uid;
    profileRow.updated_at = now;
  }

  if (record.role === "admin") {
    const userRoles = getTableRows("user_roles");
    if (!userRoles.some((r) => r.user_id === record!.id && r.role === "admin")) {
      userRoles.unshift({ id: randomUUID(), user_id: record.id, role: "admin", created_at: now });
    }
    const adminAccess = getTableRows("admin_access");
    if (!adminAccess.some((a) => a.user_id === record!.id || String(a.email || "").toLowerCase() === email)) {
      adminAccess.unshift({ id: randomUUID(), user_id: record.id, email, created_at: now });
    }
  }

  saveStoreNow();
  void syncRowsToFirestore("profiles", [profileRow]);

  const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
  const token = signUserBearerToken(record.id, record.email, record.role, expiresAt);
  return {
    ok: true,
    isNewUser,
    user: {
      id: record.id,
      email: record.email,
      name: String(profileRow.name || record.name),
      role: record.role,
      avatar_url: (profileRow.avatar_url as string | null) ?? null,
    },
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

/** Read-only helper over all tables for authorized server functions. */
export function adminReadDb<T>(fn: (db: Record<string, DbRow[]>) => T): T {
  const store = loadStore();
  return fn(store.tables);
}

/** Atomic read-modify-save helper over all tables for authorized server functions. */
export function adminMutateDb<T>(fn: (db: Record<string, DbRow[]>) => T): T {
  const store = loadStore();
  const result = fn(store.tables);
  saveStoreNow();
  return result;
}

const SERVER_ADMIN_ACTOR: AuthActor = {
  authenticated: true,
  isAdmin: true,
  userId: null,
  email: null,
};

class ServerAdminQueryBuilder<T = any> implements PromiseLike<{
  data: T;
  error: { message: string; code?: string } | null;
  count: number | null;
}> {
  private spec: DbQuerySpec;
  constructor(table: string) {
    this.spec = { table, action: "select", columns: "*", filters: [], orders: [] };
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
  insert(payload: DbRow | DbRow[]) {
    this.spec.action = "insert";
    this.spec.payload = payload;
    return this;
  }
  update(payload: DbRow) {
    this.spec.action = "update";
    this.spec.payload = payload;
    return this;
  }
  upsert(payload: DbRow | DbRow[], opts?: { onConflict?: string }) {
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
    this.spec.filters!.push({ op: "eq", col, val });
    return this;
  }
  neq(col: string, val: unknown) {
    this.spec.filters!.push({ op: "neq", col, val });
    return this;
  }
  gt(col: string, val: unknown) {
    this.spec.filters!.push({ op: "gt", col, val });
    return this;
  }
  gte(col: string, val: unknown) {
    this.spec.filters!.push({ op: "gte", col, val });
    return this;
  }
  lt(col: string, val: unknown) {
    this.spec.filters!.push({ op: "lt", col, val });
    return this;
  }
  lte(col: string, val: unknown) {
    this.spec.filters!.push({ op: "lte", col, val });
    return this;
  }
  like(col: string, val: string) {
    this.spec.filters!.push({ op: "like", col, val });
    return this;
  }
  ilike(col: string, val: string) {
    this.spec.filters!.push({ op: "ilike", col, val });
    return this;
  }
  in(col: string, val: unknown[]) {
    this.spec.filters!.push({ op: "in", col, val });
    return this;
  }
  is(col: string, val: unknown) {
    this.spec.filters!.push({ op: "is", col, val });
    return this;
  }
  not(col: string, operator: string, val: unknown) {
    this.spec.filters!.push({ op: "not", col, operator, val });
    return this;
  }
  or(expr: string) {
    this.spec.filters!.push({ op: "or", expr });
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.spec.orders!.push({ col, ascending: opts?.ascending !== false });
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
  abortSignal(_signal: AbortSignal) {
    return this;
  }
  then<TResult1 = { data: T; error: { message: string; code?: string } | null; count: number | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: T; error: { message: string; code?: string } | null; count: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    const res = executeDbQuery(this.spec, SERVER_ADMIN_ACTOR);
    return Promise.resolve({
      data: res.data as T,
      error: res.error,
      count: res.count,
    }).then(onfulfilled, onrejected);
  }
}

/**
 * Server-only Supabase-compatible admin query client backed directly by
 * SMFTA SHOP's persisted runtime database (`app-db.server.ts`).
 */
export function createAppDbAdminClient() {
  return {
    from<T = any>(table: string) {
      return new ServerAdminQueryBuilder<T>(table);
    },
    async rpc(fn: string, args: Record<string, unknown> = {}) {
      if (fn === "approve_queued_image") {
        return approveQueuedProductImageServer(String(args.queue_id ?? ""), SERVER_ADMIN_ACTOR);
      }
      return executeDbRpc(fn, args, SERVER_ADMIN_ACTOR);
    },
    storage: {
      from(bucketName: string) {
        return {
          async upload(
            destPath: string,
            data: Buffer | Uint8Array | ArrayBuffer | Blob,
            opts?: { contentType?: string; upsert?: boolean },
          ) {
            const buf =
              Buffer.isBuffer(data)
                ? data
                : data instanceof Uint8Array
                  ? Buffer.from(data)
                  : data instanceof ArrayBuffer
                    ? Buffer.from(data)
                    : Buffer.from(await (data as Blob).arrayBuffer());
            const res = await storeImageInFirebaseStorageServer({
              bucketName,
              filePath: destPath,
              buffer: buf,
              contentType: opts?.contentType || "image/webp",
            });
            if (!res.ok) {
              return { data: null, error: { message: res.error || "Storage upload failed" } };
            }
            return {
              data: {
                path: res.storagePath || destPath,
                publicUrl: res.downloadUrl,
              },
              error: null,
            };
          },
          async list(_prefix = "", opts?: { search?: string }) {
            const imgs = getTableRows("product_images");
            const matches = opts?.search
              ? imgs.filter((i) => String(i.storage_path || "").includes(opts.search!))
              : imgs;
            return {
              data: matches.map((m) => ({ name: path.basename(String(m.storage_path || "")) })),
              error: null,
            };
          },
          async remove(pathsToRemove: string[]) {
            return { data: pathsToRemove, error: null };
          },
          getPublicUrl(filePath: string) {
            return { data: { publicUrl: `/firebase-storage/${bucketName}/${filePath}` } };
          },
          async createSignedUrl(filePath: string, _expiresIn = 3600) {
            return {
              data: { signedUrl: `/firebase-storage/${bucketName}/${filePath}` },
              error: null,
            };
          },
        };
      },
    },
  };
}
