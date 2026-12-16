// Live Admin AI toolset operating directly on app-db.server.ts.
// Covers Product, Category, Order, User, Settings, and Provider Management.
//
// HARD ISOLATION BOUNDARY:
// Admin AI can NEVER modify Website AI's providers (`ai_scope === "website"`),
// Website AI prompt (`site_assistant_prompt`), or Website AI configuration.

import { tool } from "ai";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { getTableRows, saveStoreNow } from "@/lib/app-db.server";
import {
  verifyProviderKey,
  testProviderConnection,
  validateProviderBaseUrl,
  type ProviderId,
} from "@/lib/ai-verify.server";
import { clearAiChainCache } from "@/lib/ai-chain.server";

export const WEBSITE_AI_PROTECTED_SETTING_KEYS = new Set([
  "site_assistant_prompt",
  "website_ai_prompt",
  "website_ai_config",
  "website_ai_provider",
  "website_ai_model",
]);

export function isWebsiteAiProtectedKey(key: string): boolean {
  const clean = String(key ?? "").trim().toLowerCase();
  if (!clean) return false;
  if (WEBSITE_AI_PROTECTED_SETTING_KEYS.has(clean)) return true;
  return /^(site_assistant|website_ai)_/i.test(clean);
}

function ok(data: unknown, message = "OK") {
  return { success: true, message, data };
}

function fail(message: string) {
  return { success: false, message };
}

function maskKey(k: unknown): string {
  const s = String(k ?? "").trim();
  if (!s) return "";
  if (s.length <= 8) return "••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function buildLocalAdminTools(ctx: {
  userId: string;
  isSuperAdmin: boolean;
  email: string | null;
}) {
  return {
    // ── Dashboard Stats ────────────────────────────────────────────────────
    query_stats: tool({
      description: "Get live counts and revenue statistics across products, categories, orders, users, and AI providers.",
      inputSchema: z.object({}),
      execute: async () => {
        const products = getTableRows("products").filter((p) => !p.deleted_at);
        const categories = getTableRows("categories").filter((c) => !c.deleted_at);
        const orders = getTableRows("orders");
        const users = getTableRows("profiles");
        const keys = getTableRows("ai_api_keys");
        const revenue = orders
          .filter((o) => o.status === "complete" || o.status === "completed")
          .reduce((sum, o) => sum + Number(o.price ?? 0), 0);
        return ok({
          products: products.length,
          categories: categories.length,
          orders: orders.length,
          pending_orders: orders.filter((o) => o.status === "pending").length,
          completed_revenue_bdt: revenue,
          users: users.length,
          admin_ai_providers: keys.filter((k) => k.ai_scope === "admin").length,
          website_ai_providers: keys.filter((k) => k.ai_scope !== "admin").length,
        });
      },
    }),

    // ── Products ───────────────────────────────────────────────────────────
    list_products: tool({
      description: "List live products from the SMFTA SHOP catalog.",
      inputSchema: z.object({
        search: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
      execute: async ({ search, limit }) => {
        const q = (search ?? "").trim().toLowerCase();
        const rows = getTableRows("products")
          .filter((p) => !p.deleted_at)
          .filter((p) => !q || String(p.name ?? "").toLowerCase().includes(q) || String(p.slug ?? "").toLowerCase().includes(q))
          .slice(0, limit ?? 30)
          .map((p) => ({
            id: p.id,
            slug: p.slug,
            name: p.name,
            category_key: p.category_key,
            price: p.price,
            stock: p.stock,
            status: p.status,
            packages_count: Array.isArray(p.packages) ? p.packages.length : 0,
          }));
        return ok(rows, `Found ${rows.length} product(s)`);
      },
    }),

    create_product: tool({
      description:
        "Create a new live product in SMFTA SHOP with optional packages/variants so it appears immediately on the storefront.",
      inputSchema: z.object({
        name: z.string().min(1),
        slug: z.string().optional(),
        category_key: z.string().optional(),
        price: z.number().nonnegative(),
        description: z.string().optional(),
        image_url: z.string().optional(),
        stock: z.number().int().nonnegative().optional(),
        packages: z
          .array(z.object({ label: z.string(), price: z.number().nonnegative() }))
          .optional(),
      }),
      execute: async (input) => {
        const now = new Date().toISOString();
        const slug =
          input.slug?.trim() ||
          input.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "") ||
          `product-${Date.now()}`;
        const categories = getTableRows("categories").filter((c) => !c.deleted_at);
        const catKey = (input.category_key ?? "topup").trim().toLowerCase();
        const matchedCat =
          categories.find(
            (c) =>
              String(c.slug ?? "").toLowerCase() === catKey ||
              String(c.name ?? "").toLowerCase().includes(catKey) ||
              String(c.id ?? "") === input.category_key,
          ) ?? categories[0];

        const productId = `prod-${randomUUID().slice(0, 8)}`;
        const pkgList =
          Array.isArray(input.packages) && input.packages.length > 0
            ? input.packages
            : [{ label: "Standard", price: input.price }];
        const minPrice = Math.min(...pkgList.map((p) => Number(p.price) || 0));

        const row = {
          id: productId,
          slug,
          name: input.name.trim(),
          category_key: matchedCat?.slug ?? catKey,
          category_id: matchedCat?.id ?? null,
          category: matchedCat?.name ?? catKey,
          price: minPrice,
          stock: input.stock ?? 999,
          low_stock_threshold: 5,
          image_url: input.image_url?.trim() || null,
          packages: pkgList,
          description: input.description ?? `${input.name.trim()} instant delivery via SMFTA SHOP.`,
          active: true,
          is_active: true,
          status: "active",
          deleted_at: null,
          created_at: now,
          updated_at: now,
        };
        getTableRows("products").unshift(row);

        const variants = getTableRows("product_variants");
        pkgList.forEach((pkg, idx) => {
          variants.push({
            id: `var-${randomUUID().slice(0, 8)}`,
            product_id: productId,
            name: pkg.label,
            label: pkg.label,
            price: pkg.price,
            stock: input.stock ?? 999,
            sort_order: idx + 1,
            active: true,
            is_active: true,
            created_at: now,
            updated_at: now,
          });
        });

        saveStoreNow();
        return ok(row, `Created live product "${row.name}" with ${pkgList.length} package(s)`);
      },
    }),

    update_product: tool({
      description: "Update an existing product by id or name.",
      inputSchema: z.object({
        id: z.string().optional(),
        name_match: z.string().optional(),
        set: z.object({
          name: z.string().optional(),
          price: z.number().nonnegative().optional(),
          stock: z.number().int().nonnegative().optional(),
          status: z.enum(["active", "inactive", "draft"]).optional(),
          description: z.string().optional(),
          packages: z.array(z.object({ label: z.string(), price: z.number().nonnegative() })).optional(),
        }),
      }),
      execute: async ({ id, name_match, set }) => {
        const rows = getTableRows("products");
        const prod = id
          ? rows.find((p) => p.id === id)
          : name_match
            ? rows.find((p) => String(p.name ?? "").toLowerCase().includes(name_match.toLowerCase()))
            : null;
        if (!prod) return fail("Product not found");
        Object.assign(prod, set, { updated_at: new Date().toISOString() });
        if (Array.isArray(set.packages) && set.packages.length > 0 && set.price === undefined) {
          prod.price = Math.min(...set.packages.map((x) => Number(x.price) || 0));
        }
        saveStoreNow();
        return ok({ id: prod.id, name: prod.name, price: prod.price, status: prod.status }, `Updated product "${prod.name}"`);
      },
    }),

    delete_product: tool({
      description: "Delete (soft-delete) a product. Requires admin confirmation.",
      inputSchema: z.object({ id: z.string().min(1) }),
      execute: async ({ id }) => {
        const prod = getTableRows("products").find((p) => p.id === id);
        if (!prod) return fail("Product not found");
        prod.deleted_at = new Date().toISOString();
        prod.status = "inactive";
        saveStoreNow();
        return ok({ id: prod.id, name: prod.name }, `Deleted product "${prod.name}"`);
      },
    }),

    // ── Categories ─────────────────────────────────────────────────────────
    list_categories: tool({
      description: "List all product categories.",
      inputSchema: z.object({}),
      execute: async () => {
        const rows = getTableRows("categories").filter((c) => !c.deleted_at);
        return ok(rows, `Found ${rows.length} categories`);
      },
    }),

    create_category: tool({
      description: "Create a new active storefront category.",
      inputSchema: z.object({
        name: z.string().min(1),
        slug: z.string().optional(),
        subtitle: z.string().optional(),
      }),
      execute: async ({ name, slug, subtitle }) => {
        const now = new Date().toISOString();
        const cleanSlug =
          slug?.trim() ||
          name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "") ||
          `cat-${Date.now()}`;
        const row = {
          id: `cat-${randomUUID().slice(0, 8)}`,
          slug: cleanSlug,
          name: name.trim(),
          subtitle: subtitle ?? null,
          sort_order: getTableRows("categories").length + 1,
          active: true,
          is_active: true,
          status: "active",
          deleted_at: null,
          created_at: now,
          updated_at: now,
        };
        getTableRows("categories").push(row);
        saveStoreNow();
        return ok(row, `Created category "${row.name}"`);
      },
    }),

    update_category: tool({
      description: "Update a category name, subtitle, or status.",
      inputSchema: z.object({
        id: z.string().min(1),
        name: z.string().optional(),
        subtitle: z.string().optional(),
        status: z.enum(["active", "inactive"]).optional(),
      }),
      execute: async ({ id, ...patch }) => {
        const cat = getTableRows("categories").find((c) => c.id === id);
        if (!cat) return fail("Category not found");
        Object.assign(cat, patch, { updated_at: new Date().toISOString() });
        saveStoreNow();
        return ok(cat, `Updated category "${cat.name}"`);
      },
    }),

    delete_category: tool({
      description: "Delete a category. Requires admin confirmation.",
      inputSchema: z.object({ id: z.string().min(1) }),
      execute: async ({ id }) => {
        const cat = getTableRows("categories").find((c) => c.id === id);
        if (!cat) return fail("Category not found");
        cat.deleted_at = new Date().toISOString();
        cat.status = "inactive";
        saveStoreNow();
        return ok({ id: cat.id, name: cat.name }, `Deleted category "${cat.name}"`);
      },
    }),

    // ── Orders ─────────────────────────────────────────────────────────────
    list_orders: tool({
      description: "List recent customer orders, optionally filtered by status.",
      inputSchema: z.object({
        status: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
      execute: async ({ status, limit }) => {
        const rows = getTableRows("orders")
          .filter((o) => !status || o.status === status)
          .slice(0, limit ?? 25);
        return ok(rows, `Found ${rows.length} order(s)`);
      },
    }),

    update_order_status: tool({
      description: "Update an order's fulfillment status (pending, processing, complete, cancelled).",
      inputSchema: z.object({
        id: z.string().min(1),
        status: z.enum(["pending", "processing", "complete", "cancelled", "refunded"]),
        note: z.string().optional(),
      }),
      execute: async ({ id, status, note }) => {
        const order = getTableRows("orders").find((o) => o.id === id);
        if (!order) return fail("Order not found");
        order.status = status;
        if (note) order.admin_note = note;
        order.updated_at = new Date().toISOString();
        saveStoreNow();
        return ok({ id: order.id, status: order.status }, `Order ${order.id} marked as ${status}`);
      },
    }),

    delete_order: tool({
      description: "Delete an order permanently. Requires admin confirmation.",
      inputSchema: z.object({ id: z.string().min(1) }),
      execute: async ({ id }) => {
        const rows = getTableRows("orders");
        const idx = rows.findIndex((o) => o.id === id);
        if (idx < 0) return fail("Order not found");
        rows.splice(idx, 1);
        saveStoreNow();
        return ok({ id }, `Deleted order ${id}`);
      },
    }),

    // ── Users ──────────────────────────────────────────────────────────────
    list_users: tool({
      description: "List registered user profiles.",
      inputSchema: z.object({
        search: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
      execute: async ({ search, limit }) => {
        const q = (search ?? "").trim().toLowerCase();
        const rows = getTableRows("profiles")
          .filter(
            (u) =>
              !q ||
              String(u.email ?? "").toLowerCase().includes(q) ||
              String(u.name ?? "").toLowerCase().includes(q) ||
              String(u.phone ?? "").toLowerCase().includes(q),
          )
          .slice(0, limit ?? 30)
          .map((u) => ({
            id: u.id,
            name: u.name ?? u.full_name,
            email: u.email,
            phone: u.phone,
            balance: u.balance ?? 0,
            banned: Boolean(u.banned),
          }));
        return ok(rows, `Found ${rows.length} user(s)`);
      },
    }),

    ban_user: tool({
      description: "Ban or unban a user account. Requires admin confirmation.",
      inputSchema: z.object({
        user_id: z.string().min(1),
        banned: z.boolean(),
      }),
      execute: async ({ user_id, banned }) => {
        const u = getTableRows("profiles").find((p) => p.id === user_id);
        if (!u) return fail("User not found");
        u.banned = banned;
        u.updated_at = new Date().toISOString();
        saveStoreNow();
        return ok({ id: u.id, email: u.email, banned }, banned ? `Banned ${u.email}` : `Unbanned ${u.email}`);
      },
    }),

    adjust_user_balance: tool({
      description: "Credit or debit a user's wallet balance in BDT. Requires admin confirmation.",
      inputSchema: z.object({
        user_id: z.string().min(1),
        delta: z.number(),
        reason: z.string().optional(),
      }),
      execute: async ({ user_id, delta, reason }) => {
        const u = getTableRows("profiles").find((p) => p.id === user_id);
        if (!u) return fail("User not found");
        const next = Math.max(0, Number(u.balance ?? 0) + delta);
        const now = new Date().toISOString();
        u.balance = next;
        u.updated_at = now;
        getTableRows("wallet_transactions").unshift({
          id: randomUUID(),
          user_id: u.id,
          amount: delta,
          type: delta >= 0 ? "credit" : "debit",
          description: reason || "Adjusted by Admin AI",
          created_at: now,
        });
        saveStoreNow();
        return ok({ id: u.id, balance: next }, `Updated balance to ৳${next}`);
      },
    }),

    // ── Settings (with strict Website AI protection boundary) ──────────────
    get_setting: tool({
      description: "Read a site setting from app_config.",
      inputSchema: z.object({ key: z.string().min(1) }),
      execute: async ({ key }) => {
        if (isWebsiteAiProtectedKey(key)) {
          return fail(
            "Access denied: Admin AI cannot read or modify Website AI configuration or prompts.",
          );
        }
        const row = getTableRows("app_config").find((r) => r.key === key);
        if (!row) return ok(null, `Setting "${key}" is not set`);
        const val = row.value && typeof row.value === "object" && "value" in row.value ? row.value.value : row.value;
        return ok({ key, value: val });
      },
    }),

    update_setting: tool({
      description:
        "Update a general site setting in app_config (requires admin confirmation for critical changes). NEVER modifies Website AI settings.",
      inputSchema: z.object({
        key: z.string().min(1),
        value: z.union([z.string(), z.number(), z.boolean()]),
      }),
      execute: async ({ key, value }) => {
        if (isWebsiteAiProtectedKey(key)) {
          return fail(
            "Boundary enforced: Admin AI is strictly prohibited from modifying Website AI provider, prompt, or configuration.",
          );
        }
        const rows = getTableRows("app_config");
        const now = new Date().toISOString();
        const idx = rows.findIndex((r) => r.key === key);
        if (idx >= 0) {
          rows[idx] = { ...rows[idx], value: { value }, updated_at: now };
        } else {
          rows.unshift({ key, value: { value }, is_public: true, created_at: now, updated_at: now });
        }
        saveStoreNow();
        return ok({ key, value }, `Updated setting "${key}"`);
      },
    }),

    // ── Provider Management (Scan & Test Custom + Other Providers; Isolate Website AI) ─
    list_providers: tool({
      description:
        "List AI providers configured in the Admin Panel (Admin AI providers + read-only status of other providers). Never exposes raw API keys.",
      inputSchema: z.object({
        scope: z.enum(["admin", "website", "all"]).optional(),
      }),
      execute: async ({ scope }) => {
        const rows = getTableRows("ai_api_keys")
          .filter((r) => {
            const s = r.ai_scope === "admin" ? "admin" : "website";
            if (!scope || scope === "all") return true;
            return s === scope;
          })
          .map((r) => ({
            id: r.id,
            label: r.label,
            scope: r.ai_scope === "admin" ? "admin" : "website",
            provider: r.provider_kind,
            base_url: r.base_url ?? null,
            active_model: r.active_model ?? r.default_model ?? null,
            models_count: Array.isArray(r.discovered_models) ? r.discovered_models.length : 0,
            is_active: Boolean(r.is_active),
            status: r.chain_status ?? "unknown",
            last_latency_ms: r.last_latency_ms ?? null,
            last_error: r.last_error ?? null,
            api_key_masked: maskKey(r.api_key),
          }));
        return ok(rows, `Found ${rows.length} provider(s)`);
      },
    }),

    scan_provider: tool({
      description:
        "Run a real 5-step discovery scan on a configured provider (including Custom OpenAI-compatible providers) or an ad-hoc provider URL + key. For Website AI providers, runs READ-ONLY diagnostics without altering Website AI configuration.",
      inputSchema: z.object({
        id: z.string().optional(),
        provider: z
          .enum(["auto", "google", "openai", "anthropic", "xai", "groq", "mistral", "custom"])
          .optional(),
        api_key: z.string().optional(),
        base_url: z.string().optional(),
        preferred_model: z.string().optional(),
      }),
      execute: async ({ id, provider, api_key, base_url, preferred_model }) => {
        if (id) {
          const row = getTableRows("ai_api_keys").find((r) => r.id === id);
          if (!row) return fail("Provider not found");
          const isWebsite = row.ai_scope !== "admin";
          const safeBase = row.base_url ? validateProviderBaseUrl(String(row.base_url)) : null;
          const res = await verifyProviderKey(String(row.api_key ?? ""), {
            provider: (row.provider_kind ?? "auto") as any,
            baseUrl: safeBase,
            preferredModel: preferred_model ?? row.active_model ?? row.default_model ?? null,
          });
          // Only mutate Admin AI rows; Website AI rows are strictly read-only from Admin AI!
          if (!isWebsite) {
            const now = new Date().toISOString();
            row.discovered_models = res.models;
            row.active_model = res.verifiedModel ?? row.active_model ?? res.models[0] ?? null;
            row.default_model = row.active_model;
            row.chain_status = res.ok ? "ok" : "broken";
            row.last_error = res.ok ? null : res.reason;
            row.last_checked_at = now;
            row.last_latency_ms = res.latencyMs;
            if (res.ok) {
              row.last_ok_at = now;
              row.last_ok_model = row.active_model;
            }
            saveStoreNow();
            clearAiChainCache("admin");
          }
          return ok(
            {
              id: row.id,
              label: row.label,
              scope: isWebsite ? "website (read-only diagnostic)" : "admin",
              ok: res.ok,
              provider: res.provider,
              base_url: res.baseUrl,
              verified_model: res.verifiedModel,
              models_found: res.models.length,
              latency_ms: res.latencyMs,
              reason: res.reason,
              steps: res.steps,
            },
            res.ok
              ? `Scan passed for ${row.label}: ${res.verifiedModel} (${res.latencyMs}ms)`
              : `Scan failed for ${row.label}: ${res.reason}`,
          );
        }

        if (!api_key?.trim()) {
          return fail("Provide either an existing provider id or an api_key + base_url to scan.");
        }
        const safeBase = base_url ? validateProviderBaseUrl(base_url) : null;
        const res = await verifyProviderKey(api_key.trim(), {
          provider: (provider ?? "auto") as any,
          baseUrl: safeBase,
          preferredModel: preferred_model ?? null,
        });
        return ok(
          {
            ok: res.ok,
            provider: res.provider,
            base_url: res.baseUrl,
            verified_model: res.verifiedModel,
            models_found: res.models.length,
            latency_ms: res.latencyMs,
            reason: res.reason,
            steps: res.steps,
          },
          res.ok
            ? `Provider scan succeeded: ${res.verifiedModel} (${res.latencyMs}ms)`
            : `Provider scan failed: ${res.reason}`,
        );
      },
    }),

    test_provider: tool({
      description:
        "Run a live connection latency test on an existing Admin Panel provider by ID. Does not modify Website AI configuration.",
      inputSchema: z.object({ id: z.string().min(1) }),
      execute: async ({ id }) => {
        const row = getTableRows("ai_api_keys").find((r) => r.id === id);
        if (!row) return fail("Provider not found");
        const isWebsite = row.ai_scope !== "admin";
        const res = await testProviderConnection({
          provider: (row.provider_kind ?? "custom") as ProviderId,
          apiKey: String(row.api_key ?? ""),
          baseUrl: row.base_url ? String(row.base_url) : null,
          model: row.active_model || row.default_model || null,
        });
        if (!isWebsite) {
          row.last_checked_at = res.checkedAt;
          row.last_latency_ms = res.latencyMs;
          row.chain_status = res.ok ? "ok" : "error";
          row.last_error = res.error;
          if (res.ok) row.last_ok_at = res.checkedAt;
          saveStoreNow();
          clearAiChainCache("admin");
        }
        return ok(
          { ...res, label: row.label, scope: isWebsite ? "website (read-only)" : "admin" },
          res.ok
            ? `Connection OK for ${row.label} (${res.latencyMs}ms)`
            : `Connection failed for ${row.label}: ${res.error}`,
        );
      },
    }),

    add_admin_provider: tool({
      description:
        "Add a new ADMIN AI provider (including Custom OpenAI-compatible providers). Strictly scoped to Admin AI; never touches Website AI. Requires admin confirmation.",
      inputSchema: z.object({
        label: z.string().min(1),
        provider: z.enum(["auto", "google", "openai", "anthropic", "xai", "groq", "mistral", "custom"]).optional(),
        api_key: z.string().min(6),
        base_url: z.string().optional(),
        model: z.string().optional(),
      }),
      execute: async ({ label, provider, api_key, base_url, model }) => {
        const safeBase = base_url ? validateProviderBaseUrl(base_url) : null;
        const scan = await verifyProviderKey(api_key.trim(), {
          provider: (provider ?? "auto") as any,
          baseUrl: safeBase,
          preferredModel: model ?? null,
        });
        const now = new Date().toISOString();
        const active = scan.verifiedModel ?? model ?? scan.models[0] ?? null;
        const newRow = {
          id: randomUUID(),
          user_id: ctx.userId,
          ai_scope: "admin",
          label: label.trim(),
          provider_kind: scan.provider,
          api_key: api_key.trim(),
          base_url: scan.baseUrl,
          default_model: active,
          active_model: active,
          discovered_models: scan.models,
          is_active: scan.ok,
          priority: 100,
          chain_status: scan.ok ? "ok" : "broken",
          last_error: scan.ok ? null : scan.reason,
          last_checked_at: now,
          last_ok_at: scan.ok ? now : null,
          last_ok_model: scan.ok ? active : null,
          last_latency_ms: scan.latencyMs,
          created_at: now,
          updated_at: now,
        };
        getTableRows("ai_api_keys").unshift(newRow);
        saveStoreNow();
        clearAiChainCache("admin");
        return ok(
          {
            id: newRow.id,
            label: newRow.label,
            scope: "admin",
            provider: newRow.provider_kind,
            verified_model: scan.verifiedModel,
            ok: scan.ok,
          },
          scan.ok
            ? `Added Admin AI provider "${newRow.label}" (${scan.verifiedModel})`
            : `Saved Admin AI provider "${newRow.label}" (verification failed: ${scan.reason})`,
        );
      },
    }),

    delete_admin_provider: tool({
      description:
        "Delete an ADMIN AI provider by ID. Strictly refuses to delete Website AI providers. Requires admin confirmation.",
      inputSchema: z.object({ id: z.string().min(1) }),
      execute: async ({ id }) => {
        const rows = getTableRows("ai_api_keys");
        const idx = rows.findIndex((r) => r.id === id);
        if (idx < 0) return fail("Provider not found");
        if (rows[idx]!.ai_scope !== "admin") {
          return fail(
            "Boundary enforced: Admin AI cannot delete or modify a Website AI provider.",
          );
        }
        const [removed] = rows.splice(idx, 1);
        saveStoreNow();
        clearAiChainCache("admin");
        return ok({ id, label: removed?.label }, `Deleted Admin AI provider "${removed?.label}"`);
      },
    }),

    // ── Store Content & Marketing (Offers, Sliders, Notices, Coupons, Redeem, Payments, Links) ─
    manage_store_items: tool({
      description:
        "Full CRUD on offers, offer_types, sliders, notices, coupons, redeem_codes, payment_methods, payment_gateways, support_links, social_links.",
      inputSchema: z.object({
        table: z.enum([
          "offers",
          "offer_types",
          "sliders",
          "notices",
          "coupons",
          "redeem_codes",
          "payment_methods",
          "payment_gateways",
          "support_links",
          "social_links",
        ]),
        action: z.enum(["list", "create", "update", "delete"]),
        id: z.string().optional(),
        data: z.record(z.string(), z.any()).optional(),
      }),
      execute: async ({ table, action, id, data }) => {
        const rows = getTableRows(table);
        const now = new Date().toISOString();
        if (action === "list") {
          return ok(rows.slice(0, 40), `Found ${rows.length} row(s) in ${table}`);
        }
        if (action === "create") {
          const row = {
            id: `${table.slice(0, 3)}-${randomUUID().slice(0, 8)}`,
            ...(data ?? {}),
            created_at: now,
            updated_at: now,
          };
          rows.unshift(row);
          saveStoreNow();
          return ok(row, `Created entry in ${table}`);
        }
        if (!id) return fail(`id is required for ${action}`);
        const idx = rows.findIndex((r) => r.id === id);
        if (idx < 0) return fail(`Row ${id} not found in ${table}`);
        if (action === "update") {
          Object.assign(rows[idx], data ?? {}, { updated_at: now });
          saveStoreNow();
          return ok(rows[idx], `Updated ${id} in ${table}`);
        }
        const [removed] = rows.splice(idx, 1);
        saveStoreNow();
        return ok(removed, `Deleted ${id} from ${table}`);
      },
    }),

    // ── Wallet Topups & Support Tickets ────────────────────────────────────
    manage_wallet_and_tickets: tool({
      description:
        "List, approve, or reject customer wallet topups, and list/reply/update customer support tickets.",
      inputSchema: z.object({
        action: z.enum([
          "list_topups",
          "approve_topup",
          "reject_topup",
          "list_tickets",
          "reply_ticket",
          "update_ticket_status",
        ]),
        id: z.string().optional(),
        message: z.string().optional(),
        status: z.enum(["open", "pending", "resolved", "closed"]).optional(),
      }),
      execute: async ({ action, id, message, status }) => {
        const now = new Date().toISOString();
        if (action === "list_topups") {
          const topups = getTableRows("wallet_topups").slice(0, 30);
          return ok(topups, `Found ${topups.length} wallet topup(s)`);
        }
        if (action === "approve_topup" || action === "reject_topup") {
          if (!id) return fail("Topup id is required");
          const topup = getTableRows("wallet_topups").find((t) => t.id === id);
          if (!topup) return fail("Wallet topup not found");
          if (action === "approve_topup" && topup.status !== "approved") {
            const profile = getTableRows("profiles").find((p) => p.id === topup.user_id);
            const amt = Number(topup.amount ?? 0);
            if (profile) {
              profile.balance = Number(profile.balance ?? 0) + amt;
              profile.updated_at = now;
            }
            getTableRows("wallet_transactions").unshift({
              id: randomUUID(),
              user_id: topup.user_id,
              amount: amt,
              type: "credit",
              description: `Wallet topup approved (${topup.trx_id ?? topup.id})`,
              created_at: now,
            });
            topup.status = "approved";
            topup.updated_at = now;
            saveStoreNow();
            return ok(topup, `Approved wallet topup ৳${amt}`);
          }
          topup.status = "rejected";
          if (message) topup.note = message;
          topup.updated_at = now;
          saveStoreNow();
          return ok(topup, "Rejected wallet topup");
        }
        if (action === "list_tickets") {
          const tickets = getTableRows("support_tickets").slice(0, 30);
          return ok(tickets, `Found ${tickets.length} support ticket(s)`);
        }
        if (!id) return fail("Ticket id is required");
        const ticket = getTableRows("support_tickets").find((t) => t.id === id);
        if (!ticket) return fail("Ticket not found");
        if (action === "reply_ticket") {
          if (!message?.trim()) return fail("Reply message is required");
          const msg = {
            id: randomUUID(),
            ticket_id: ticket.id,
            sender_id: ctx.userId,
            sender_role: "admin",
            message: message.trim(),
            created_at: now,
            updated_at: now,
          };
          getTableRows("support_ticket_messages").push(msg);
          ticket.updated_at = now;
          saveStoreNow();
          return ok(msg, `Replied to ticket ${ticket.id}`);
        }
        ticket.status = status ?? "resolved";
        ticket.updated_at = now;
        saveStoreNow();
        return ok(ticket, `Updated ticket ${ticket.id} to ${ticket.status}`);
      },
    }),

    // ── AI Permissions Management ──────────────────────────────────────────
    manage_ai_permissions: tool({
      description:
        "Inspect, enable all, toggle, or reset Admin Panel AI permissions (ai_permissions table).",
      inputSchema: z.object({
        action: z.enum(["list", "enable_all", "toggle", "reset_defaults"]),
        key: z.string().optional(),
        enabled: z.boolean().optional(),
      }),
      execute: async ({ action, key, enabled }) => {
        const { DEFAULT_AI_PERMISSIONS } = await import("@/lib/ai-permissions-defaults");
        const rows = getTableRows("ai_permissions");
        const now = new Date().toISOString();
        if (rows.length === 0) {
          for (const d of DEFAULT_AI_PERMISSIONS) {
            rows.push({ ...d, enabled: true, requires_confirmation: false, updated_at: now });
          }
          saveStoreNow();
        }
        if (action === "list") {
          return ok(
            {
              total: rows.length,
              enabled_count: rows.filter((r) => r.enabled).length,
              disabled_keys: rows.filter((r) => !r.enabled).map((r) => r.key),
            },
            `${rows.filter((r) => r.enabled).length}/${rows.length} permissions enabled`,
          );
        }
        if (action === "enable_all" || action === "reset_defaults") {
          rows.length = 0;
          for (const d of DEFAULT_AI_PERMISSIONS) {
            rows.push({
              ...d,
              enabled: action === "enable_all" ? true : d.enabled,
              updated_at: now,
            });
          }
          saveStoreNow();
          return ok({ total: rows.length, enabled: rows.filter((r) => r.enabled).length }, "All AI permissions enabled");
        }
        if (!key) return fail("Permission key is required");
        const target = rows.find((r) => r.key === key);
        if (!target) return fail(`Permission "${key}" not found`);
        target.enabled = enabled ?? !target.enabled;
        target.updated_at = now;
        saveStoreNow();
        return ok(target, `${key} set to ${target.enabled}`);
      },
    }),

    // ── Full Admin Database Access (with strict Website AI isolation) ────────
    db_full_access: tool({
      description:
        "Full read/write access across Admin & Store database tables (products, categories, orders, profiles, app_config, app_settings, copyright_policy, seo_settings, content_pages, sms_payments, live_domains, partners, etc.). Strictly blocks mutating Website AI rows.",
      inputSchema: z.object({
        action: z.enum(["list_tables", "select", "insert", "update", "delete"]),
        table: z.string().optional(),
        id: z.string().optional(),
        data: z.record(z.string(), z.any()).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ action, table, id, data, limit }) => {
        const TABLES = [
          "products", "categories", "offers", "offer_types", "sliders", "notices",
          "orders", "profiles", "coupons", "redeem_codes", "wallet_topups",
          "wallet_transactions", "wallet_refunds", "payment_methods", "payment_gateways",
          "support_tickets", "support_ticket_messages", "support_links", "social_links",
          "app_config", "app_settings", "content_pages", "notifications", "sms_payments",
          "partners", "device_bans", "activity_logs", "ai_permissions",
        ];
        if (action === "list_tables") {
          return ok(TABLES, `Available tables (${TABLES.length})`);
        }
        if (!table) return fail("table name is required");
        if (table === "ai_api_keys" && action !== "select") {
          return fail("Use provider tools (add_admin_provider / delete_admin_provider) for AI keys.");
        }
        if (table === "ai_internal_instructions") {
          return fail("Manage copyright internal instructions via Copyright Settings.");
        }
        if ((table === "app_config" || table === "app_settings") && action !== "select") {
          const checkKey = String(id ?? data?.key ?? "");
          if (isWebsiteAiProtectedKey(checkKey)) {
            return fail("Boundary enforced: Admin AI cannot modify Website AI configuration.");
          }
        }
        const rows = getTableRows(table);
        const now = new Date().toISOString();
        if (action === "select") {
          const sliced = rows.slice(0, limit ?? 25).map((r) =>
            table === "ai_api_keys" ? { ...r, api_key: maskKey(r.api_key) } : r,
          );
          return ok(sliced, `Read ${sliced.length}/${rows.length} row(s) from ${table}`);
        }
        if (action === "insert") {
          const row = { id: randomUUID(), ...(data ?? {}), created_at: now, updated_at: now };
          rows.unshift(row);
          saveStoreNow();
          return ok(row, `Inserted row into ${table}`);
        }
        if (!id) return fail("id is required for update/delete");
        const idx = rows.findIndex((r) => r.id === id || r.key === id);
        if (idx < 0) return fail(`Row "${id}" not found in ${table}`);
        if (action === "update") {
          Object.assign(rows[idx], data ?? {}, { updated_at: now });
          saveStoreNow();
          return ok(rows[idx], `Updated ${id} in ${table}`);
        }
        const [removed] = rows.splice(idx, 1);
        saveStoreNow();
        return ok(removed, `Deleted ${id} from ${table}`);
      },
    }),

    // ── Storefront Page / Banner / Offer Builder ────────────────────────────
    create_store_page_or_section: tool({
      description:
        "Create or update a storefront content page (content_pages), promotional banner slider (sliders), or special offer card (offers) when the Admin asks to build a new page or storefront section.",
      inputSchema: z.object({
        kind: z.enum(["page", "slider", "offer"]),
        title: z.string().min(1),
        slug: z.string().optional(),
        body: z.string().optional(),
        link_url: z.string().optional(),
        image_url: z.string().optional(),
        discount_text: z.string().optional(),
      }),
      execute: async ({ kind, title, slug, body, link_url, image_url, discount_text }) => {
        const now = new Date().toISOString();
        if (kind === "page") {
          const cleanSlug =
            slug?.trim() ||
            title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, "") ||
            `page-${Date.now()}`;
          const rows = getTableRows("content_pages");
          const existing = rows.find((r) => r.slug === cleanSlug);
          if (existing) {
            existing.title = title.trim();
            existing.content = body ?? existing.content ?? "";
            existing.is_active = true;
            existing.updated_at = now;
            saveStoreNow();
            return ok(existing, `Updated storefront page "${existing.title}" (/page/${cleanSlug})`);
          }
          const created = {
            id: `page-${randomUUID().slice(0, 8)}`,
            slug: cleanSlug,
            title: title.trim(),
            content: body ?? "",
            is_active: true,
            created_at: now,
            updated_at: now,
          };
          rows.unshift(created);
          saveStoreNow();
          return ok(created, `Created storefront page "${created.title}"`);
        }
        if (kind === "slider") {
          const rows = getTableRows("sliders");
          const created = {
            id: `slide-${randomUUID().slice(0, 8)}`,
            title: title.trim(),
            subtitle: body ?? "",
            link_url: link_url || "/shop",
            image_url: image_url || "",
            sort_order: rows.length + 1,
            active: true,
            is_active: true,
            created_at: now,
            updated_at: now,
          };
          rows.unshift(created);
          saveStoreNow();
          return ok(created, `Created homepage banner slider "${created.title}"`);
        }
        const rows = getTableRows("offers");
        const created = {
          id: `offer-${randomUUID().slice(0, 8)}`,
          title: title.trim(),
          description: body ?? "",
          discount_text: discount_text || "Special Offer",
          link_url: link_url || "/shop",
          active: true,
          is_active: true,
          created_at: now,
          updated_at: now,
        };
        rows.unshift(created);
        saveStoreNow();
        return ok(created, `Created storefront offer "${created.title}"`);
      },
    }),

    // ── Admin-Only External MCP Server Manager ──────────────────────────────
    manage_mcp_servers: tool({
      description:
        "Manage external MCP (Model Context Protocol) servers connected strictly to Admin AI. Actions: list, add_and_discover, discover, toggle, delete.",
      inputSchema: z.object({
        action: z.enum(["list", "add_and_discover", "discover", "toggle", "delete"]),
        id: z.string().optional(),
        name: z.string().optional(),
        url: z.string().optional(),
        auth_header_name: z.string().optional(),
        auth_token: z.string().optional(),
        is_active: z.boolean().optional(),
      }),
      execute: async ({ action, id, name, url, auth_header_name, auth_token, is_active }) => {
        const {
          validateSafeMcpUrl,
          slugifyMcpName,
          encryptMcpSecret,
          decryptMcpSecret,
          maskMcpSecret,
          discoverMcpServerTools,
        } = await import("@/lib/mcp-client.server");

        const rows = getTableRows("ai_mcp_servers");
        const now = new Date().toISOString();

        if (action === "list") {
          const list = rows.map((r) => ({
            id: r.id,
            name: r.name,
            url: r.url,
            is_active: r.is_active !== false,
            status: r.status || "untested",
            tools_count: Array.isArray(r.discovered_tools) ? r.discovered_tools.length : 0,
            tools: Array.isArray(r.discovered_tools)
              ? r.discovered_tools.map((t: any) => t.name)
              : [],
            last_error: r.last_error ?? null,
          }));
          return ok(list, `Found ${list.length} Admin MCP server(s)`);
        }

        if (action === "add_and_discover") {
          if (!name?.trim() || !url?.trim()) {
            return fail("Both name and HTTPS url are required to connect an MCP server.");
          }
          const safe = validateSafeMcpUrl(url);
          if (!safe.ok || !safe.url) return fail(safe.error || "Invalid MCP URL");
          const headerName = (auth_header_name || "Authorization").trim();
          const discovery = await discoverMcpServerTools({
            url: safe.url,
            authHeaderName: headerName,
            authToken: auth_token?.trim() || null,
          });
          const created = {
            id: `mcp-${randomUUID().slice(0, 10)}`,
            name: name.trim(),
            slug: slugifyMcpName(name.trim()),
            url: safe.url,
            auth_header_name: headerName,
            auth_token_encrypted: encryptMcpSecret(auth_token),
            auth_token_masked: maskMcpSecret(auth_token),
            notes: "",
            is_active: true,
            status: discovery.ok ? "connected" : "error",
            discovered_tools: discovery.ok ? discovery.tools : [],
            last_error: discovery.ok ? null : (discovery.error || "Discovery failed"),
            last_latency_ms: discovery.latencyMs,
            last_checked_at: now,
            created_at: now,
            updated_at: now,
          };
          rows.unshift(created);
          saveStoreNow();
          return ok(
            {
              id: created.id,
              name: created.name,
              status: created.status,
              tools_discovered: created.discovered_tools.length,
              error: created.last_error,
            },
            discovery.ok
              ? `Connected MCP server "${created.name}" (${created.discovered_tools.length} tools ready on next message)`
              : `Saved MCP server "${created.name}", but connection check failed: ${created.last_error}`,
          );
        }

        if (!id) return fail("MCP server id is required.");
        const idx = rows.findIndex((r) => r.id === id);
        if (idx < 0) return fail(`MCP server "${id}" not found.`);
        const target = rows[idx]!;

        if (action === "discover") {
          const discovery = await discoverMcpServerTools({
            url: String(target.url || ""),
            authHeaderName: target.auth_header_name,
            authToken: decryptMcpSecret(target.auth_token_encrypted),
          });
          target.status = discovery.ok ? "connected" : "error";
          target.discovered_tools = discovery.ok ? discovery.tools : target.discovered_tools || [];
          target.last_error = discovery.ok ? null : (discovery.error || "Discovery failed");
          target.last_latency_ms = discovery.latencyMs;
          target.last_checked_at = now;
          target.updated_at = now;
          saveStoreNow();
          return ok(
            { id: target.id, status: target.status, tools: target.discovered_tools.length },
            discovery.ok
              ? `Discovered ${target.discovered_tools.length} tools from "${target.name}"`
              : `Discovery failed: ${target.last_error}`,
          );
        }

        if (action === "toggle") {
          target.is_active = is_active ?? !target.is_active;
          target.updated_at = now;
          saveStoreNow();
          return ok({ id: target.id, is_active: target.is_active }, `MCP server "${target.name}" set to ${target.is_active ? "active" : "off"}`);
        }

        rows.splice(idx, 1);
        saveStoreNow();
        return ok({ id }, `Deleted MCP server "${target.name}"`);
      },
    }),

    navigate_to: tool({
      description: "Navigate the Admin Panel to a specific section path (e.g. /admin/products, /admin/ai-settings, /admin/orders).",
      inputSchema: z.object({
        path: z.string().startsWith("/admin"),
      }),
      execute: async ({ path }) => ok({ path }, `Navigating to ${path}`),
    }),
  };
}
