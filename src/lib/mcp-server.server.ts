import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  getActivePrimarySupabaseConfig,
  getTableRows,
  isPrivateAppConfigKey,
  saveStoreNow,
  syncStoreToPrimarySupabase,
} from "@/lib/app-db.server";
import {
  EXTENDED_INBOUND_MCP_TOOLS,
  executeExtendedInboundMcpTool,
} from "@/lib/mcp-extended-tools.server";

async function flushSupabaseIfVercel(tables?: string[]): Promise<void> {
  if (!getActivePrimarySupabaseConfig()) return;
  await syncStoreToPrimarySupabase(tables).catch(() => {});
}

export const INBOUND_MCP_CONFIG_KEY = "admin_inbound_mcp_config";

export interface InboundMcpConfigRecord {
  enabled: boolean;
  token_hash: string | null;
  token_prefix: string | null;
  created_at: string | null;
  last_used_at: string | null;
  request_count: number;
}

export interface PublicInboundMcpStatus {
  enabled: boolean;
  has_token: boolean;
  token_prefix: string | null;
  created_at: string | null;
  last_used_at: string | null;
  request_count: number;
  tool_count: number;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function timingSafeHexEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function defaultInboundConfig(): InboundMcpConfigRecord {
  return {
    enabled: false,
    token_hash: null,
    token_prefix: null,
    created_at: null,
    last_used_at: null,
    request_count: 0,
  };
}

export function loadInboundMcpConfig(): InboundMcpConfigRecord {
  const rows = getTableRows("app_config");
  const row = rows.find((r) => r.key === INBOUND_MCP_CONFIG_KEY);
  if (!row || !row.value) return defaultInboundConfig();
  try {
    const parsed =
      typeof row.value === "string" ? JSON.parse(row.value) : (row.value as Record<string, unknown>);
    return {
      enabled: Boolean(parsed?.enabled),
      token_hash: typeof parsed?.token_hash === "string" && parsed.token_hash ? parsed.token_hash : null,
      token_prefix:
        typeof parsed?.token_prefix === "string" && parsed.token_prefix ? parsed.token_prefix : null,
      created_at: typeof parsed?.created_at === "string" ? parsed.created_at : null,
      last_used_at: typeof parsed?.last_used_at === "string" ? parsed.last_used_at : null,
      request_count:
        typeof parsed?.request_count === "number" && Number.isFinite(parsed.request_count)
          ? parsed.request_count
          : 0,
    };
  } catch {
    return defaultInboundConfig();
  }
}

function persistInboundMcpConfig(cfg: InboundMcpConfigRecord): void {
  const rows = getTableRows("app_config");
  const now = new Date().toISOString();
  const payload = JSON.stringify(cfg);
  const existing = rows.find((r) => r.key === INBOUND_MCP_CONFIG_KEY);
  if (existing) {
    existing.value = payload;
    existing.is_public = false;
    existing.updated_at = now;
  } else {
    rows.unshift({
      key: INBOUND_MCP_CONFIG_KEY,
      value: payload,
      is_public: false,
      created_at: now,
      updated_at: now,
    });
  }
  saveStoreNow();
}

export function getPublicInboundMcpStatus(): PublicInboundMcpStatus {
  const cfg = loadInboundMcpConfig();
  return {
    enabled: cfg.enabled,
    has_token: Boolean(cfg.token_hash),
    token_prefix: cfg.token_prefix,
    created_at: cfg.created_at,
    last_used_at: cfg.last_used_at,
    request_count: cfg.request_count,
    tool_count: INBOUND_MCP_TOOLS.length,
  };
}

export async function generateInboundMcpToken(): Promise<{
  token: string;
  status: PublicInboundMcpStatus;
}> {
  const rawToken = `smfta_mcp_${randomBytes(24).toString("base64url")}`;
  const now = new Date().toISOString();
  const prev = loadInboundMcpConfig();
  const next: InboundMcpConfigRecord = {
    enabled: true,
    token_hash: sha256Hex(rawToken),
    token_prefix: `${rawToken.slice(0, 16)}••••${rawToken.slice(-4)}`,
    created_at: now,
    last_used_at: prev.last_used_at,
    request_count: prev.request_count,
  };
  persistInboundMcpConfig(next);
  await flushSupabaseIfVercel(["app_config"]);
  return { token: rawToken, status: getPublicInboundMcpStatus() };
}

export async function setInboundMcpEnabled(enabled: boolean): Promise<PublicInboundMcpStatus> {
  const prev = loadInboundMcpConfig();
  const next: InboundMcpConfigRecord = {
    ...prev,
    enabled: Boolean(enabled),
  };
  persistInboundMcpConfig(next);
  await flushSupabaseIfVercel(["app_config"]);
  return getPublicInboundMcpStatus();
}

export async function revokeInboundMcpToken(): Promise<PublicInboundMcpStatus> {
  const next: InboundMcpConfigRecord = {
    enabled: false,
    token_hash: null,
    token_prefix: null,
    created_at: null,
    last_used_at: null,
    request_count: 0,
  };
  persistInboundMcpConfig(next);
  await flushSupabaseIfVercel(["app_config"]);
  return getPublicInboundMcpStatus();
}

export function extractBearerFromRequest(request: Request): string | null {
  const auth = (request.headers.get("authorization") || "").trim();
  if (auth.toLowerCase().startsWith("bearer ")) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  const alt = (request.headers.get("x-mcp-token") || "").trim();
  return alt || null;
}

export function verifyInboundMcpBearerToken(token: string | null): {
  ok: boolean;
  status: number;
  error?: string;
} {
  const cfg = loadInboundMcpConfig();
  if (!cfg.enabled) {
    return {
      ok: false,
      status: 403,
      error: "Inbound Admin MCP server is disabled. Enable it in /admin/ai-settings → MCP tab.",
    };
  }
  if (!cfg.token_hash) {
    return {
      ok: false,
      status: 401,
      error: "No Admin MCP token configured. Generate a token in /admin/ai-settings → MCP tab.",
    };
  }
  const clean = (token || "").trim();
  if (!clean || clean.length < 16 || clean.length > 256) {
    return { ok: false, status: 401, error: "Missing or invalid MCP Bearer token." };
  }
  const candidateHash = sha256Hex(clean);
  if (!timingSafeHexEquals(candidateHash, cfg.token_hash)) {
    return { ok: false, status: 401, error: "Invalid MCP Bearer token." };
  }
  cfg.last_used_at = new Date().toISOString();
  cfg.request_count = (cfg.request_count || 0) + 1;
  persistInboundMcpConfig(cfg);
  return { ok: true, status: 200 };
}

function recordMcpAudit(toolName: string, args: Record<string, unknown>, outcome: "ok" | "error", summary: string): void {
  try {
    const logs = getTableRows("admin_assistant_audit");
    logs.unshift({
      id: randomUUID(),
      admin_user_id: "external-mcp-client",
      admin_email: "external-mcp@smftashop.local",
      tool_name: `mcp:${toolName}`,
      args_summary: JSON.stringify(args).slice(0, 600),
      outcome,
      summary: summary.slice(0, 400),
      created_at: new Date().toISOString(),
    });
    if (logs.length > 500) logs.length = 500;
  } catch {
    // Non-fatal audit log failure
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

function safeImageUrl(url: unknown): string | null {
  const s = String(url ?? "").trim();
  if (!s) return null;
  if (s.startsWith("/assets/") || s.startsWith("/")) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.toString();
    return null;
  } catch {
    return null;
  }
}

export interface McpToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const INBOUND_MCP_TOOLS: McpToolSpec[] = [
  {
    name: "get_store_summary",
    description:
      "Get live SMFTA SHOP store dashboard statistics: products, categories, total & pending orders, revenue, customers, pending wallet top-ups, and open support escalations.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_products",
    description:
      "List SMFTA SHOP products with their categories, prices, active state, and packages/variants. Optionally filter by search text or category_slug.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Optional search keyword matching name or slug" },
        category_slug: { type: "string", description: "Optional category slug filter" },
        include_inactive: { type: "boolean", description: "Include inactive products (default true)" },
        limit: { type: "number", description: "Max items to return (default 50, max 100)" },
      },
    },
  },
  {
    name: "create_product",
    description:
      "Create a new product in SMFTA SHOP (game top-up, AI subscription, token account, gift card, etc.) with optional packages/variants. Immediately visible on the storefront and synced to database.",
    inputSchema: {
      type: "object",
      required: ["name", "base_price"],
      properties: {
        name: { type: "string", description: "Product display title (e.g. 'Muse AI Pro Account')" },
        slug: { type: "string", description: "Optional URL slug (auto-generated from name if omitted)" },
        category_slug: {
          type: "string",
          description: "Category slug (e.g. 'ai-subscriptions', 'ff-topup', 'game-topup'). Auto-matches or uses first category.",
        },
        base_price: { type: "number", description: "Starting price in BDT (Taka)" },
        description: { type: "string", description: "Product description shown to customers" },
        image_url: { type: "string", description: "Optional image URL (/assets/... or https://...)" },
        delivery_type: {
          type: "string",
          enum: ["uid", "ingame", "voucher", "subscription", "account", "manual"],
          description: "Delivery type (default 'subscription' or 'uid')",
        },
        input_label: { type: "string", description: "Checkout input label (e.g. 'Player UID' or 'Email / WhatsApp')" },
        is_active: { type: "boolean", description: "Whether product is active on storefront (default true)" },
        featured: { type: "boolean", description: "Mark product as featured (default false)" },
        variants: {
          type: "array",
          description: "Optional list of packages/variants for this product",
          items: {
            type: "object",
            required: ["label", "price"],
            properties: {
              label: { type: "string", description: "Package label (e.g. '10M Tokens Account')" },
              price: { type: "number", description: "Price in BDT" },
              usd_price: { type: "number", description: "Optional USD display price" },
              stock: { type: "number", description: "Stock count (default 999)" },
            },
          },
        },
      },
    },
  },
  {
    name: "update_product",
    description:
      "Update an existing SMFTA SHOP product by id or slug (name, price, image_url, description, active status, featured, category, or replace variants/packages).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Product ID" },
        slug: { type: "string", description: "Product slug (used if id not provided)" },
        name: { type: "string" },
        base_price: { type: "number" },
        description: { type: "string" },
        image_url: { type: "string" },
        category_slug: { type: "string" },
        is_active: { type: "boolean" },
        featured: { type: "boolean" },
        variants: {
          type: "array",
          description: "If provided, replaces product variants/packages",
          items: {
            type: "object",
            required: ["label", "price"],
            properties: {
              label: { type: "string" },
              price: { type: "number" },
              usd_price: { type: "number" },
              stock: { type: "number" },
            },
          },
        },
      },
    },
  },
  {
    name: "delete_product",
    description: "Remove a product from SMFTA SHOP by id or slug.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        slug: { type: "string" },
      },
    },
  },
  {
    name: "list_categories",
    description: "List all store categories sorted by sort_order.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "create_category",
    description: "Create a new product category in SMFTA SHOP.",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string" },
        slug: { type: "string" },
        sort_order: { type: "number" },
        is_active: { type: "boolean" },
      },
    },
  },
  {
    name: "update_category",
    description: "Update an existing category by id or slug.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        slug: { type: "string" },
        name: { type: "string" },
        sort_order: { type: "number" },
        is_active: { type: "boolean" },
      },
    },
  },
  {
    name: "delete_category",
    description: "Delete a category by id or slug.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        slug: { type: "string" },
      },
    },
  },
  {
    name: "list_orders",
    description: "List customer orders with optional status filter and search.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", description: "Optional status filter (pending, processing, completed, cancelled, refunded)" },
        search: { type: "string", description: "Search by order id, product, player_id, or trx_id" },
        limit: { type: "number", description: "Max rows (default 30, max 100)" },
      },
    },
  },
  {
    name: "update_order_status",
    description: "Update an order's status and optional delivery note or redeem/account credentials.",
    inputSchema: {
      type: "object",
      required: ["order_id", "status"],
      properties: {
        order_id: { type: "string" },
        status: { type: "string", enum: ["pending", "processing", "completed", "cancelled", "refunded"] },
        delivery_note: { type: "string" },
        payment_status: { type: "string", enum: ["unpaid", "verified", "paid", "failed", "refunded"] },
      },
    },
  },
  {
    name: "list_users",
    description: "List registered customer accounts (id, name, email, phone, wallet balance, banned status).",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "adjust_user_balance",
    description: "Credit (positive delta) or debit (negative delta) a customer's wallet balance in BDT and log the wallet transaction.",
    inputSchema: {
      type: "object",
      required: ["user_id_or_email", "delta", "reason"],
      properties: {
        user_id_or_email: { type: "string", description: "Customer profile ID or email address" },
        delta: { type: "number", description: "Amount in BDT (positive to add, negative to deduct)" },
        reason: { type: "string", description: "Audit reason shown in wallet history" },
      },
    },
  },
  {
    name: "toggle_user_ban",
    description: "Ban or unban a customer account by profile ID or email.",
    inputSchema: {
      type: "object",
      required: ["user_id_or_email", "banned"],
      properties: {
        user_id_or_email: { type: "string" },
        banned: { type: "boolean" },
      },
    },
  },
  {
    name: "list_sliders",
    description: "List all homepage hero banners/sliders.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "manage_slider",
    description: "Create, update, or delete a homepage hero banner/slider.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "string" },
        title: { type: "string" },
        subtitle: { type: "string" },
        image_url: { type: "string" },
        link_url: { type: "string" },
        button_text: { type: "string" },
        sort_order: { type: "number" },
        is_active: { type: "boolean" },
      },
    },
  },
  {
    name: "list_coupons",
    description: "List all store discount coupons.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "manage_coupon",
    description: "Create, update, or delete a store discount coupon.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "string" },
        code: { type: "string" },
        discount_type: { type: "string", enum: ["percent", "fixed"] },
        discount_value: { type: "number" },
        min_order: { type: "number" },
        max_uses: { type: "number" },
        is_active: { type: "boolean" },
      },
    },
  },
  {
    name: "list_notices",
    description: "List all storefront notices/announcements.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "manage_notice",
    description: "Create, update, or delete a storefront notice/announcement.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "string" },
        title: { type: "string" },
        message: { type: "string" },
        is_active: { type: "boolean" },
      },
    },
  },
  {
    name: "get_site_settings",
    description: "Read public SMFTA SHOP site settings (site_name, support contacts, currency rate, banners, notices). Never exposes private secrets or API keys.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "update_site_settings",
    description: "Update public SMFTA SHOP site settings (key/value pairs in app_config). Private/secret keys cannot be modified here.",
    inputSchema: {
      type: "object",
      required: ["key", "value"],
      properties: {
        key: { type: "string", description: "Public setting key (e.g. 'site_name', 'support_whatsapp', 'support_telegram', 'notice_bar_text')" },
        value: { type: "string", description: "New value" },
      },
    },
  },
  {
    name: "list_payment_gateways",
    description: "List all configured payment methods/gateways (bKash, Nagad, Rocket, etc.).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "update_payment_gateway",
    description: "Update a payment gateway's account number, instructions, or active state.",
    inputSchema: {
      type: "object",
      required: ["id_or_name"],
      properties: {
        id_or_name: { type: "string" },
        account_number: { type: "string" },
        instructions: { type: "string" },
        is_active: { type: "boolean" },
      },
    },
  },
  {
    name: "list_support_escalations",
    description: "List customer support tickets / admin escalations submitted from Website AI or support page.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "resolve_support_escalation",
    description: "Mark a customer support ticket/escalation as resolved or in_progress with an admin note.",
    inputSchema: {
      type: "object",
      required: ["ticket_id", "status"],
      properties: {
        ticket_id: { type: "string" },
        status: { type: "string", enum: ["open", "in_progress", "resolved", "closed"] },
        admin_reply: { type: "string" },
      },
    },
  },
  ...EXTENDED_INBOUND_MCP_TOOLS,
];

async function executeInboundMcpTool(
  name: string,
  rawArgs: Record<string, unknown>,
): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
  const now = new Date().toISOString();

  switch (name) {
    case "get_store_summary": {
      const products = getTableRows("products").filter((p) => !p.deleted_at);
      const categories = getTableRows("categories");
      const orders = getTableRows("orders");
      const profiles = getTableRows("profiles");
      const topups = getTableRows("wallet_topups");
      const tickets = getTableRows("support_tickets");
      const completedRevenue = orders
        .filter((o) => o.status === "completed")
        .reduce((acc, o) => acc + (Number(o.total_price ?? o.amount ?? 0) || 0), 0);
      return {
        ok: true,
        data: {
          store: "SMFTA SHOP",
          total_products: products.length,
          active_products: products.filter((p) => p.is_active !== false).length,
          total_categories: categories.length,
          total_orders: orders.length,
          pending_orders: orders.filter((o) => o.status === "pending" || o.status === "processing").length,
          completed_orders: orders.filter((o) => o.status === "completed").length,
          completed_revenue_bdt: completedRevenue,
          total_users: profiles.length,
          pending_wallet_topups: topups.filter((t) => t.status === "pending").length,
          open_support_tickets: tickets.filter((t) => t.status !== "resolved" && t.status !== "closed").length,
        },
      };
    }

    case "list_products": {
      const search = String(args.search ?? "").trim().toLowerCase();
      const catSlug = String(args.category_slug ?? "").trim().toLowerCase();
      const includeInactive = args.include_inactive !== false;
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 50));
      const categories = getTableRows("categories");
      const variants = getTableRows("product_variants");
      const catById = new Map(categories.map((c) => [c.id, c]));

      const filtered = getTableRows("products")
        .filter((p) => !p.deleted_at)
        .filter((p) => (includeInactive ? true : p.is_active !== false))
        .filter((p) => {
          if (catSlug) {
            const c = catById.get(p.category_id);
            const slugMatch =
              String(c?.slug ?? "").toLowerCase() === catSlug ||
              String(p.category_key ?? "").toLowerCase() === catSlug;
            if (!slugMatch) return false;
          }
          if (search) {
            const hay = `${p.name ?? ""} ${p.slug ?? ""} ${p.description ?? ""}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        })
        .slice(0, limit)
        .map((p) => {
          const cat = catById.get(p.category_id);
          const pVars = variants
            .filter((v) => v.product_id === p.id)
            .map((v) => ({ id: v.id, label: v.label, price: v.price, stock: v.stock }));
          return {
            id: p.id,
            name: p.name,
            slug: p.slug,
            category: cat?.name ?? p.category_key ?? null,
            category_slug: cat?.slug ?? p.category_key ?? null,
            base_price: p.base_price ?? p.price ?? 0,
            image_url: p.image_url ?? null,
            is_active: p.is_active !== false,
            featured: Boolean(p.featured),
            variants: pVars,
          };
        });
      return { ok: true, data: { count: filtered.length, products: filtered } };
    }

    case "create_product": {
      const nameStr = String(args.name ?? "").trim();
      const basePrice = Number(args.base_price);
      if (!nameStr || nameStr.length > 140) {
        return { ok: false, error: "Valid product name (1-140 chars) is required." };
      }
      if (!Number.isFinite(basePrice) || basePrice < 0) {
        return { ok: false, error: "Valid non-negative base_price is required." };
      }

      const products = getTableRows("products");
      const categories = getTableRows("categories");
      const variantsTable = getTableRows("product_variants");

      const requestedCatSlug = String(args.category_slug ?? "").trim().toLowerCase();
      let category =
        categories.find(
          (c) =>
            String(c.slug ?? "").toLowerCase() === requestedCatSlug ||
            String(c.name ?? "").toLowerCase() === requestedCatSlug,
        ) ?? categories[0];

      if (!category) {
        category = {
          id: randomUUID(),
          name: requestedCatSlug ? requestedCatSlug.toUpperCase() : "GENERAL",
          slug: requestedCatSlug || "general",
          sort_order: 10,
          is_active: true,
          created_at: now,
          updated_at: now,
        };
        categories.push(category);
      }

      let productSlug = slugify(String(args.slug ?? "") || nameStr) || `product-${randomUUID().slice(0, 6)}`;
      if (products.some((p) => !p.deleted_at && p.slug === productSlug)) {
        productSlug = `${productSlug}-${randomUUID().slice(0, 4)}`;
      }

      const productId = randomUUID();
      const chosenImg = safeImageUrl(args.image_url) ?? "/assets/banners/ai-subscriptions-banner.png";
      const activeFlag = args.is_active !== false;

      const createdVariants: Array<Record<string, unknown>> = [];
      const rawVariants = Array.isArray(args.variants) ? args.variants : [];
      if (rawVariants.length > 0) {
        rawVariants.forEach((v: any, idx: number) => {
          const label = String(v?.label ?? "").trim();
          const price = Number(v?.price);
          if (!label || !Number.isFinite(price) || price < 0) return;
          const vRow = {
            id: randomUUID(),
            product_id: productId,
            label,
            price,
            usd_price: typeof v?.usd_price === "number" ? v.usd_price : null,
            stock: typeof v?.stock === "number" ? v.stock : 999,
            is_active: true,
            sort_order: idx + 1,
            created_at: now,
            updated_at: now,
          };
          variantsTable.push(vRow);
          createdVariants.push(vRow);
        });
      } else {
        const defaultVar = {
          id: randomUUID(),
          product_id: productId,
          label: `${nameStr} — Standard`,
          price: basePrice,
          stock: 999,
          is_active: true,
          sort_order: 1,
          created_at: now,
          updated_at: now,
        };
        variantsTable.push(defaultVar);
        createdVariants.push(defaultVar);
      }

      const productRow = {
        id: productId,
        name: nameStr,
        slug: productSlug,
        category_id: category.id,
        category_key: category.slug,
        base_price: basePrice,
        price: basePrice,
        description: String(args.description ?? "").trim(),
        image: chosenImg,
        image_url: chosenImg,
        packages: createdVariants.map((v) => ({ label: String(v.label), price: Number(v.price) })),
        delivery_type: String(args.delivery_type ?? "subscription"),
        input_label: String(args.input_label ?? "Email / Player ID"),
        is_active: activeFlag,
        status: activeFlag ? "active" : "inactive",
        featured: Boolean(args.featured),
        sort_order: products.length + 1,
        deleted_at: null,
        created_at: now,
        updated_at: now,
      };
      products.unshift(productRow);

      recordMcpAudit("create_product", args, "ok", `Created product "${nameStr}" (${productSlug})`);
      saveStoreNow();
      await flushSupabaseIfVercel(["products", "product_variants", "categories", "admin_assistant_audit"]);
      return {
        ok: true,
        data: {
          product: productRow,
          variants: createdVariants,
          storefront_url: `/topup/${productSlug}`,
        },
      };
    }

    case "update_product": {
      const id = String(args.id ?? "").trim();
      const slug = String(args.slug ?? "").trim().toLowerCase();
      const products = getTableRows("products");
      const target = products.find(
        (p) => !p.deleted_at && ((id && p.id === id) || (slug && String(p.slug ?? "").toLowerCase() === slug)),
      );
      if (!target) return { ok: false, error: "Product not found." };

      if (typeof args.name === "string" && args.name.trim()) target.name = args.name.trim();
      if (typeof args.base_price === "number" && Number.isFinite(args.base_price) && args.base_price >= 0) {
        target.base_price = args.base_price;
        target.price = args.base_price;
      }
      if (typeof args.description === "string") target.description = args.description.trim();
      if (typeof args.image_url === "string") {
        const img = safeImageUrl(args.image_url);
        if (img) {
          target.image = img;
          target.image_url = img;
        }
      }
      if (typeof args.is_active === "boolean") {
        target.is_active = args.is_active;
        target.status = args.is_active ? "active" : "inactive";
      }
      if (typeof args.featured === "boolean") target.featured = args.featured;
      if (typeof args.category_slug === "string" && args.category_slug.trim()) {
        const cat = getTableRows("categories").find(
          (c) => String(c.slug ?? "").toLowerCase() === args.category_slug!.toString().trim().toLowerCase(),
        );
        if (cat) {
          target.category_id = cat.id;
          target.category_key = cat.slug;
        }
      }
      target.updated_at = now;

      if (Array.isArray(args.variants)) {
        const variantsTable = getTableRows("product_variants");
        for (let i = variantsTable.length - 1; i >= 0; i--) {
          if (variantsTable[i]?.product_id === target.id) variantsTable.splice(i, 1);
        }
        const newPackages: Array<{ label: string; price: number }> = [];
        args.variants.forEach((v: any, idx: number) => {
          const label = String(v?.label ?? "").trim();
          const price = Number(v?.price);
          if (!label || !Number.isFinite(price) || price < 0) return;
          variantsTable.push({
            id: randomUUID(),
            product_id: target.id,
            label,
            price,
            usd_price: typeof v?.usd_price === "number" ? v.usd_price : null,
            stock: typeof v?.stock === "number" ? v.stock : 999,
            is_active: true,
            sort_order: idx + 1,
            created_at: now,
            updated_at: now,
          });
          newPackages.push({ label, price });
        });
        if (newPackages.length > 0) target.packages = newPackages;
      }

      recordMcpAudit("update_product", args, "ok", `Updated product "${target.name}"`);
      saveStoreNow();
      await flushSupabaseIfVercel(["products", "product_variants", "admin_assistant_audit"]);
      return { ok: true, data: { product: target } };
    }

    case "delete_product": {
      const id = String(args.id ?? "").trim();
      const slug = String(args.slug ?? "").trim().toLowerCase();
      const products = getTableRows("products");
      const target = products.find(
        (p) => !p.deleted_at && ((id && p.id === id) || (slug && String(p.slug ?? "").toLowerCase() === slug)),
      );
      if (!target) return { ok: false, error: "Product not found." };
      target.deleted_at = now;
      target.is_active = false;
      target.status = "inactive";
      target.updated_at = now;
      recordMcpAudit("delete_product", args, "ok", `Deleted product "${target.name}" (${target.slug})`);
      saveStoreNow();
      await flushSupabaseIfVercel(["products", "admin_assistant_audit"]);
      return { ok: true, data: { deleted_id: target.id, slug: target.slug, name: target.name } };
    }

    case "list_categories": {
      const cats = getTableRows("categories")
        .slice()
        .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
      return { ok: true, data: { count: cats.length, categories: cats } };
    }

    case "create_category": {
      const nameStr = String(args.name ?? "").trim();
      if (!nameStr) return { ok: false, error: "Category name is required." };
      const cats = getTableRows("categories");
      const catSlug = slugify(String(args.slug ?? "") || nameStr) || `cat-${randomUUID().slice(0, 6)}`;
      if (cats.some((c) => String(c.slug ?? "").toLowerCase() === catSlug)) {
        return { ok: false, error: `Category with slug "${catSlug}" already exists.` };
      }
      const created = {
        id: randomUUID(),
        name: nameStr,
        slug: catSlug,
        sort_order: typeof args.sort_order === "number" ? args.sort_order : cats.length + 1,
        is_active: args.is_active !== false,
        created_at: now,
        updated_at: now,
      };
      cats.push(created);
      recordMcpAudit("create_category", args, "ok", `Created category "${nameStr}"`);
      saveStoreNow();
      await flushSupabaseIfVercel(["categories", "admin_assistant_audit"]);
      return { ok: true, data: { category: created } };
    }

    case "update_category": {
      const id = String(args.id ?? "").trim();
      const slug = String(args.slug ?? "").trim().toLowerCase();
      const cats = getTableRows("categories");
      const target = cats.find(
        (c) => (id && c.id === id) || (slug && String(c.slug ?? "").toLowerCase() === slug),
      );
      if (!target) return { ok: false, error: "Category not found." };
      if (typeof args.name === "string" && args.name.trim()) target.name = args.name.trim();
      if (typeof args.sort_order === "number") target.sort_order = args.sort_order;
      if (typeof args.is_active === "boolean") target.is_active = args.is_active;
      target.updated_at = now;
      recordMcpAudit("update_category", args, "ok", `Updated category "${target.name}"`);
      saveStoreNow();
      await flushSupabaseIfVercel(["categories", "admin_assistant_audit"]);
      return { ok: true, data: { category: target } };
    }

    case "delete_category": {
      const id = String(args.id ?? "").trim();
      const slug = String(args.slug ?? "").trim().toLowerCase();
      const cats = getTableRows("categories");
      const idx = cats.findIndex(
        (c) => (id && c.id === id) || (slug && String(c.slug ?? "").toLowerCase() === slug),
      );
      if (idx < 0) return { ok: false, error: "Category not found." };
      const [removed] = cats.splice(idx, 1);
      recordMcpAudit("delete_category", args, "ok", `Deleted category "${removed?.name}"`);
      saveStoreNow();
      await flushSupabaseIfVercel(["categories", "admin_assistant_audit"]);
      return { ok: true, data: { deleted_id: removed?.id, name: removed?.name } };
    }

    case "list_orders": {
      const status = String(args.status ?? "").trim().toLowerCase();
      const search = String(args.search ?? "").trim().toLowerCase();
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
      const orders = getTableRows("orders")
        .filter((o) => (!status ? true : String(o.status ?? "").toLowerCase() === status))
        .filter((o) => {
          if (!search) return true;
          const hay = `${o.id ?? ""} ${o.product_name ?? ""} ${o.package_label ?? ""} ${o.player_id ?? ""} ${o.trx_id ?? ""}`.toLowerCase();
          return hay.includes(search);
        })
        .slice(0, limit);
      return { ok: true, data: { count: orders.length, orders } };
    }

    case "update_order_status": {
      const orderId = String(args.order_id ?? "").trim();
      const status = String(args.status ?? "").trim();
      const orders = getTableRows("orders");
      const target = orders.find((o) => o.id === orderId);
      if (!target) return { ok: false, error: "Order not found." };
      target.status = status;
      if (typeof args.delivery_note === "string") target.delivery_note = args.delivery_note.trim();
      if (typeof args.payment_status === "string") target.payment_status = args.payment_status;
      target.updated_at = now;
      recordMcpAudit("update_order_status", args, "ok", `Order ${orderId} -> ${status}`);
      saveStoreNow();
      await flushSupabaseIfVercel(["orders", "admin_assistant_audit"]);
      return { ok: true, data: { order: target } };
    }

    case "list_users": {
      const search = String(args.search ?? "").trim().toLowerCase();
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
      const users = getTableRows("profiles")
        .filter((u) => {
          if (!search) return true;
          const hay = `${u.id ?? ""} ${u.name ?? ""} ${u.full_name ?? ""} ${u.email ?? ""} ${u.phone ?? ""}`.toLowerCase();
          return hay.includes(search);
        })
        .slice(0, limit)
        .map((u) => ({
          id: u.id,
          name: u.full_name || u.name || "",
          email: u.email || "",
          phone: u.phone || "",
          balance: Number(u.balance ?? 0),
          banned: Boolean(u.banned),
          created_at: u.created_at,
        }));
      return { ok: true, data: { count: users.length, users } };
    }

    case "adjust_user_balance": {
      const key = String(args.user_id_or_email ?? "").trim().toLowerCase();
      const delta = Number(args.delta);
      const reason = String(args.reason ?? "Admin MCP adjustment").trim();
      if (!key || !Number.isFinite(delta) || delta === 0) {
        return { ok: false, error: "user_id_or_email and non-zero numeric delta are required." };
      }
      const profiles = getTableRows("profiles");
      const target = profiles.find(
        (p) => String(p.id ?? "").toLowerCase() === key || String(p.email ?? "").toLowerCase() === key,
      );
      if (!target) return { ok: false, error: "User not found." };
      const prevBal = Number(target.balance ?? 0) || 0;
      const nextBal = Math.max(0, prevBal + delta);
      target.balance = nextBal;
      target.updated_at = now;
      getTableRows("wallet_transactions").unshift({
        id: randomUUID(),
        user_id: target.id,
        type: delta > 0 ? "credit" : "debit",
        amount: Math.abs(delta),
        balance_after: nextBal,
        description: reason,
        created_at: now,
      });
      recordMcpAudit("adjust_user_balance", args, "ok", `${target.email}: ${prevBal} -> ${nextBal}`);
      saveStoreNow();
      await flushSupabaseIfVercel(["profiles", "wallet_transactions", "admin_assistant_audit"]);
      return { ok: true, data: { user_id: target.id, email: target.email, previous_balance: prevBal, new_balance: nextBal } };
    }

    case "toggle_user_ban": {
      const key = String(args.user_id_or_email ?? "").trim().toLowerCase();
      const banned = Boolean(args.banned);
      const target = getTableRows("profiles").find(
        (p) => String(p.id ?? "").toLowerCase() === key || String(p.email ?? "").toLowerCase() === key,
      );
      if (!target) return { ok: false, error: "User not found." };
      target.banned = banned;
      target.updated_at = now;
      recordMcpAudit("toggle_user_ban", args, "ok", `${target.email} banned=${banned}`);
      saveStoreNow();
      await flushSupabaseIfVercel(["profiles", "admin_assistant_audit"]);
      return { ok: true, data: { user_id: target.id, email: target.email, banned } };
    }

    case "list_sliders": {
      return { ok: true, data: { sliders: getTableRows("sliders") } };
    }

    case "manage_slider": {
      const action = String(args.action ?? "");
      const sliders = getTableRows("sliders");
      if (action === "create") {
        const img = safeImageUrl(args.image_url);
        if (!img) return { ok: false, error: "Valid image_url is required for slider." };
        const row = {
          id: randomUUID(),
          title: String(args.title ?? "").trim(),
          subtitle: String(args.subtitle ?? "").trim(),
          image_url: img,
          link_url: String(args.link_url ?? "/").trim(),
          button_text: String(args.button_text ?? "এখনই দেখুন").trim(),
          sort_order: typeof args.sort_order === "number" ? args.sort_order : sliders.length + 1,
          is_active: args.is_active !== false,
          created_at: now,
          updated_at: now,
        };
        sliders.push(row);
        recordMcpAudit("manage_slider", args, "ok", `Created slider "${row.title}"`);
        saveStoreNow();
        await flushSupabaseIfVercel(["sliders", "admin_assistant_audit"]);
        return { ok: true, data: { slider: row } };
      }
      const targetIdx = sliders.findIndex((s) => s.id === args.id);
      if (targetIdx < 0) return { ok: false, error: "Slider not found." };
      if (action === "delete") {
        const [removed] = sliders.splice(targetIdx, 1);
        recordMcpAudit("manage_slider", args, "ok", `Deleted slider ${removed?.id}`);
        saveStoreNow();
        await flushSupabaseIfVercel(["sliders", "admin_assistant_audit"]);
        return { ok: true, data: { deleted_id: removed?.id } };
      }
      const target = sliders[targetIdx]!;
      if (typeof args.title === "string") target.title = args.title.trim();
      if (typeof args.subtitle === "string") target.subtitle = args.subtitle.trim();
      if (typeof args.image_url === "string") {
        const img = safeImageUrl(args.image_url);
        if (img) target.image_url = img;
      }
      if (typeof args.link_url === "string") target.link_url = args.link_url.trim();
      if (typeof args.button_text === "string") target.button_text = args.button_text.trim();
      if (typeof args.sort_order === "number") target.sort_order = args.sort_order;
      if (typeof args.is_active === "boolean") target.is_active = args.is_active;
      target.updated_at = now;
      recordMcpAudit("manage_slider", args, "ok", `Updated slider ${target.id}`);
      saveStoreNow();
      await flushSupabaseIfVercel(["sliders", "admin_assistant_audit"]);
      return { ok: true, data: { slider: target } };
    }

    case "list_coupons": {
      return { ok: true, data: { coupons: getTableRows("coupons") } };
    }

    case "manage_coupon": {
      const action = String(args.action ?? "");
      const coupons = getTableRows("coupons");
      if (action === "create") {
        const code = String(args.code ?? "").trim().toUpperCase();
        const val = Number(args.discount_value);
        if (!code || !Number.isFinite(val) || val <= 0) {
          return { ok: false, error: "Valid code and positive discount_value required." };
        }
        const row = {
          id: randomUUID(),
          code,
          discount_type: args.discount_type === "fixed" ? "fixed" : "percent",
          discount_value: val,
          min_order: Number(args.min_order ?? 0) || 0,
          max_uses: Number(args.max_uses ?? 100) || 100,
          used_count: 0,
          is_active: args.is_active !== false,
          created_at: now,
          updated_at: now,
        };
        coupons.unshift(row);
        recordMcpAudit("manage_coupon", args, "ok", `Created coupon ${code}`);
        saveStoreNow();
        await flushSupabaseIfVercel(["coupons", "admin_assistant_audit"]);
        return { ok: true, data: { coupon: row } };
      }
      const idx = coupons.findIndex(
        (c) => c.id === args.id || (args.code && String(c.code).toUpperCase() === String(args.code).toUpperCase()),
      );
      if (idx < 0) return { ok: false, error: "Coupon not found." };
      if (action === "delete") {
        const [removed] = coupons.splice(idx, 1);
        recordMcpAudit("manage_coupon", args, "ok", `Deleted coupon ${removed?.code}`);
        saveStoreNow();
        await flushSupabaseIfVercel(["coupons", "admin_assistant_audit"]);
        return { ok: true, data: { deleted_id: removed?.id, code: removed?.code } };
      }
      const target = coupons[idx]!;
      if (typeof args.discount_value === "number" && args.discount_value > 0) target.discount_value = args.discount_value;
      if (typeof args.min_order === "number") target.min_order = args.min_order;
      if (typeof args.max_uses === "number") target.max_uses = args.max_uses;
      if (typeof args.is_active === "boolean") target.is_active = args.is_active;
      target.updated_at = now;
      recordMcpAudit("manage_coupon", args, "ok", `Updated coupon ${target.code}`);
      saveStoreNow();
      await flushSupabaseIfVercel(["coupons", "admin_assistant_audit"]);
      return { ok: true, data: { coupon: target } };
    }

    case "list_notices": {
      return { ok: true, data: { notices: getTableRows("notices") } };
    }

    case "manage_notice": {
      const action = String(args.action ?? "");
      const notices = getTableRows("notices");
      if (action === "create") {
        const msg = String(args.message ?? "").trim();
        if (!msg) return { ok: false, error: "Notice message is required." };
        const row = {
          id: randomUUID(),
          title: String(args.title ?? "Notice").trim(),
          message: msg,
          is_active: args.is_active !== false,
          created_at: now,
          updated_at: now,
        };
        notices.unshift(row);
        recordMcpAudit("manage_notice", args, "ok", `Created notice "${row.title}"`);
        saveStoreNow();
        await flushSupabaseIfVercel(["notices", "admin_assistant_audit"]);
        return { ok: true, data: { notice: row } };
      }
      const idx = notices.findIndex((n) => n.id === args.id);
      if (idx < 0) return { ok: false, error: "Notice not found." };
      if (action === "delete") {
        const [removed] = notices.splice(idx, 1);
        recordMcpAudit("manage_notice", args, "ok", `Deleted notice ${removed?.id}`);
        saveStoreNow();
        await flushSupabaseIfVercel(["notices", "admin_assistant_audit"]);
        return { ok: true, data: { deleted_id: removed?.id } };
      }
      const target = notices[idx]!;
      if (typeof args.title === "string") target.title = args.title.trim();
      if (typeof args.message === "string") target.message = args.message.trim();
      if (typeof args.is_active === "boolean") target.is_active = args.is_active;
      target.updated_at = now;
      recordMcpAudit("manage_notice", args, "ok", `Updated notice ${target.id}`);
      saveStoreNow();
      await flushSupabaseIfVercel(["notices", "admin_assistant_audit"]);
      return { ok: true, data: { notice: target } };
    }

    case "get_site_settings": {
      const rows = getTableRows("app_config").filter(
        (r) => r.is_public !== false && !isPrivateAppConfigKey(r.key),
      );
      const settings: Record<string, unknown> = {};
      for (const r of rows) settings[String(r.key)] = r.value;
      return { ok: true, data: { settings } };
    }

    case "update_site_settings": {
      const key = String(args.key ?? "").trim();
      const value = String(args.value ?? "");
      if (!key || isPrivateAppConfigKey(key)) {
        return { ok: false, error: "Cannot modify private/restricted configuration key via MCP." };
      }
      const rows = getTableRows("app_config");
      const existing = rows.find((r) => r.key === key);
      if (existing) {
        existing.value = value;
        existing.updated_at = now;
      } else {
        rows.unshift({ key, value, is_public: true, created_at: now, updated_at: now });
      }
      recordMcpAudit("update_site_settings", { key }, "ok", `Updated public setting "${key}"`);
      saveStoreNow();
      await flushSupabaseIfVercel(["app_config", "admin_assistant_audit"]);
      return { ok: true, data: { key, value } };
    }

    case "list_payment_gateways": {
      return { ok: true, data: { payment_gateways: getTableRows("payment_methods") } };
    }

    case "update_payment_gateway": {
      const key = String(args.id_or_name ?? "").trim().toLowerCase();
      const list = getTableRows("payment_methods");
      const target = list.find(
        (g) =>
          String(g.id ?? "").toLowerCase() === key ||
          String(g.name ?? "").toLowerCase() === key ||
          String(g.slug ?? "").toLowerCase() === key,
      );
      if (!target) return { ok: false, error: "Payment gateway not found." };
      if (typeof args.account_number === "string") target.account_number = args.account_number.trim();
      if (typeof args.instructions === "string") target.instructions = args.instructions.trim();
      if (typeof args.is_active === "boolean") target.is_active = args.is_active;
      target.updated_at = now;
      recordMcpAudit("update_payment_gateway", args, "ok", `Updated gateway "${target.name}"`);
      saveStoreNow();
      await flushSupabaseIfVercel(["payment_methods", "admin_assistant_audit"]);
      return { ok: true, data: { payment_gateway: target } };
    }

    case "list_support_escalations": {
      const status = String(args.status ?? "").trim().toLowerCase();
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
      const tickets = getTableRows("support_tickets")
        .filter((t) => (!status ? true : String(t.status ?? "").toLowerCase() === status))
        .slice(0, limit);
      return { ok: true, data: { count: tickets.length, tickets } };
    }

    case "resolve_support_escalation": {
      const ticketId = String(args.ticket_id ?? "").trim();
      const status = String(args.status ?? "resolved").trim();
      const target = getTableRows("support_tickets").find((t) => t.id === ticketId);
      if (!target) return { ok: false, error: "Support ticket not found." };
      target.status = status;
      if (typeof args.admin_reply === "string" && args.admin_reply.trim()) {
        target.admin_reply = args.admin_reply.trim();
      }
      target.updated_at = now;
      recordMcpAudit("resolve_support_escalation", args, "ok", `Ticket ${ticketId} -> ${status}`);
      saveStoreNow();
      await flushSupabaseIfVercel(["support_tickets", "admin_assistant_audit"]);
      return { ok: true, data: { ticket: target } };
    }

    default: {
      const extended = await executeExtendedInboundMcpTool(name, args, now);
      if (extended !== null) return extended;
      return { ok: false, error: `Unknown MCP tool: ${name}` };
    }
  }
}

export async function handleAdminMcpRpcRequest(
  payload: unknown,
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      status: 400,
      body: {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid JSON-RPC 2.0 request object." },
      },
    };
  }

  const req = payload as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };

  const id = req.id !== undefined ? req.id : null;
  const method = String(req.method ?? "");

  if (req.jsonrpc !== "2.0" || !method) {
    return {
      status: 400,
      body: {
        jsonrpc: "2.0",
        id,
        error: { code: -32600, message: "Request must include jsonrpc:'2.0' and method." },
      },
    };
  }

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return { status: 202, body: null };
  }

  if (method === "ping") {
    return { status: 200, body: { jsonrpc: "2.0", id, result: {} } };
  }

  if (method === "initialize") {
    return {
      status: 200,
      body: {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: "smfta-shop-admin-mcp",
            version: "2.0.0",
          },
          instructions:
            "SMFTA SHOP Full-Power Admin MCP Server v2. Manage products (including AI image generation & base64/HTTPS image upload), categories, orders, wallet top-ups/refunds, users, sliders, coupons, redeem codes, offers, FAQs, notices, branding, maintenance mode, AI prompts/cooldowns, Supabase sync, and run website/admin health checks + automatic store issue repairs.",
        },
      },
    };
  }

  if (method === "tools/list") {
    return {
      status: 200,
      body: {
        jsonrpc: "2.0",
        id,
        result: {
          tools: INBOUND_MCP_TOOLS,
        },
      },
    };
  }

  if (method === "tools/call") {
    const params = req.params && typeof req.params === "object" ? req.params : {};
    const toolName = String(params.name ?? "").trim();
    const toolArgs =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {};

    if (!toolName) {
      return {
        status: 400,
        body: {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: "tools/call requires params.name" },
        },
      };
    }

    const result = await executeInboundMcpTool(toolName, toolArgs);
    return {
      status: 200,
      body: {
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
          isError: !result.ok,
        },
      },
    };
  }

  return {
    status: 200,
    body: {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    },
  };
}
