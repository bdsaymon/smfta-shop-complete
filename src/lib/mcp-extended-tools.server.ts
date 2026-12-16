import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { generateImage } from "ai";
import {
  getActivePrimarySupabaseConfig,
  getTableRows,
  isPrivateAppConfigKey,
  saveStoreNow,
  syncStoreToPrimarySupabase,
} from "@/lib/app-db.server";
import type { McpToolSpec } from "@/lib/mcp-server.server";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const IMAGE_PROVIDER_MODELS = {
  google: "gemini-2.5-flash-image",
  openai: "gpt-image-1",
} as const;

type ImageProviderKind = keyof typeof IMAGE_PROVIDER_MODELS;

const BLOCKED_DB_TABLES = new Set([
  "ai_api_keys",
  "admin_sessions",
  "user_passwords",
  "auth_sessions",
  "admin_mcp_servers",
]);

const ALLOWED_DB_TABLES = new Set([
  "products",
  "product_variants",
  "categories",
  "orders",
  "profiles",
  "wallet_topups",
  "wallet_transactions",
  "wallet_refunds",
  "sliders",
  "coupons",
  "redeem_codes",
  "notices",
  "offers",
  "faqs",
  "payment_methods",
  "support_tickets",
  "maintenance_settings",
  "site_branding",
  "app_config",
  "activity_log",
  "admin_assistant_audit",
]);

function recordExtendedAudit(
  toolName: string,
  args: Record<string, unknown>,
  outcome: "ok" | "error",
  summary: string,
): void {
  try {
    const logs = getTableRows("admin_assistant_audit");
    const safeArgs: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(args)) {
      if (k === "base64" && typeof v === "string") {
        safeArgs[k] = `[base64 ${v.length} chars]`;
      } else {
        safeArgs[k] = v;
      }
    }
    logs.unshift({
      id: randomUUID(),
      admin_user_id: "external-mcp-client",
      admin_email: "external-mcp@smftashop.local",
      tool_name: `mcp:${toolName}`,
      args_summary: JSON.stringify(safeArgs).slice(0, 600),
      outcome,
      summary: summary.slice(0, 400),
      created_at: new Date().toISOString(),
    });
    if (logs.length > 500) logs.length = 500;
  } catch {
    // Non-fatal
  }
}

async function flushSupabase(tables?: string[]): Promise<void> {
  if (!getActivePrimarySupabaseConfig()) return;
  await syncStoreToPrimarySupabase(tables).catch(() => {});
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h === "metadata.google.internal" ||
    h === "169.254.169.254"
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  if (h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80:")) return true;
  return false;
}

function detectImageType(bytes: Uint8Array): { ext: string; mime: string } | null {
  if (bytes.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: "png", mime: "image/png" };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: "webp", mime: "image/webp" };
  }
  // GIF: GIF87a or GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return { ext: "gif", mime: "image/gif" };
  }
  return null;
}

function safeSlugPart(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "asset"
  );
}

async function persistUploadedImage(
  bytes: Uint8Array,
  labelHint: string,
): Promise<{ url: string; mime: string; bytes: number; storage: "local_public" | "data_uri" }> {
  if (!bytes.length) throw new Error("Empty image payload.");
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new Error(`Image exceeds 5MB safety limit (${bytes.length} bytes).`);
  }
  const detected = detectImageType(bytes);
  if (!detected) {
    throw new Error("Unsupported or corrupted image format. Only PNG, JPEG, WebP, or GIF allowed.");
  }

  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 10);
  const fileName = `${safeSlugPart(labelHint)}-${hash}.${detected.ext}`;

  // On writable local/container disk, persist under /public/assets/uploads so storefront loads via fast static HTTP
  if (process.env.VERCEL !== "1") {
    try {
      const uploadDir = path.join(process.cwd(), "public", "assets", "uploads");
      await fsp.mkdir(uploadDir, { recursive: true });
      const targetPath = path.join(uploadDir, fileName);
      await fsp.writeFile(targetPath, bytes);
      return {
        url: `/assets/uploads/${fileName}`,
        mime: detected.mime,
        bytes: bytes.length,
        storage: "local_public",
      };
    } catch {
      // Fall through to data URI if disk is read-only
    }
  }

  return {
    url: `data:${detected.mime};base64,${Buffer.from(bytes).toString("base64")}`,
    mime: detected.mime,
    bytes: bytes.length,
    storage: "data_uri",
  };
}

function attachImageToTarget(
  imageUrl: string,
  productIdOrSlug: string,
  sliderId: string,
  now: string,
): { attached_to: string | null; target_id?: string; target_name?: string } {
  if (productIdOrSlug) {
    const key = productIdOrSlug.toLowerCase();
    const product = getTableRows("products").find(
      (p) =>
        !p.deleted_at &&
        (String(p.id ?? "").toLowerCase() === key || String(p.slug ?? "").toLowerCase() === key),
    );
    if (product) {
      product.image = imageUrl;
      product.image_url = imageUrl;
      product.updated_at = now;
      return {
        attached_to: "product",
        target_id: String(product.id),
        target_name: String(product.name ?? product.slug),
      };
    }
  }
  if (sliderId) {
    const slider = getTableRows("sliders").find((s) => String(s.id ?? "") === sliderId);
    if (slider) {
      slider.image_url = imageUrl;
      slider.image = imageUrl;
      slider.updated_at = now;
      return {
        attached_to: "slider",
        target_id: String(slider.id),
        target_name: String(slider.title ?? slider.id),
      };
    }
  }
  return { attached_to: null };
}

function listLocalPublicImages(): string[] {
  const roots = [
    { dir: path.join(process.cwd(), "public", "assets"), prefix: "/assets" },
    { dir: path.join(process.cwd(), "public", "images", "products"), prefix: "/images/products" },
  ];
  const found: string[] = [];
  const walk = (dir: string, prefix: string, depth: number) => {
    if (depth > 3 || found.length >= 160) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= 160) break;
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, `${prefix}/${entry.name}`, depth + 1);
      } else if (/\.(png|jpe?g|webp|gif)$/i.test(entry.name)) {
        found.push(`${prefix}/${entry.name}`);
      }
    }
  };
  for (const r of roots) walk(r.dir, r.prefix, 0);
  return found.sort();
}

function isLocalAssetMissing(url: unknown): boolean {
  const s = String(url ?? "").trim();
  if (!s) return true;
  if (s.startsWith("data:image/")) return false;
  if (/^https?:\/\//i.test(s)) return false;
  if (!s.startsWith("/")) return true;
  // Prevent path traversal outside public/
  const cleanRel = s.replace(/^\/+/, "");
  const publicRoot = path.resolve(process.cwd(), "public");
  const full = path.resolve(publicRoot, cleanRel);
  if (!full.startsWith(publicRoot)) return true;
  try {
    return !fs.existsSync(full);
  } catch {
    return false;
  }
}

export const EXTENDED_INBOUND_MCP_TOOLS: McpToolSpec[] = [
  // ============ IMAGE GENERATION & MEDIA TOOLS ============
  {
    name: "generate_product_image",
    description:
      "Generate a fresh AI product thumbnail or hero banner image using the Admin's configured Google Gemini or OpenAI image provider, save it to the store, and optionally attach it directly to a product (by id or slug) or hero slider.",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        prompt: {
          type: "string",
          description: "Detailed visual prompt describing the product card or banner artwork to generate",
        },
        product_id_or_slug: {
          type: "string",
          description: "Optional product ID or slug to automatically attach the generated image to",
        },
        slider_id: {
          type: "string",
          description: "Optional hero slider ID to automatically attach the generated image to",
        },
        filename_hint: {
          type: "string",
          description: "Optional short slug for the saved image filename (e.g. 'muse-ai-pro')",
        },
      },
    },
  },
  {
    name: "upload_product_image",
    description:
      "Upload a product or banner image to SMFTA SHOP from either a base64 image (PNG/JPEG/WebP/GIF — e.g. generated by an external AI) or a safe HTTPS source_url, and optionally attach it immediately to a product or slider.",
    inputSchema: {
      type: "object",
      properties: {
        base64: {
          type: "string",
          description: "Base64 image data (raw base64 or data:image/...;base64,... URL, max 5MB)",
        },
        source_url: {
          type: "string",
          description: "Safe public HTTPS image URL to download and host locally (alternative to base64)",
        },
        product_id_or_slug: {
          type: "string",
          description: "Optional product ID or slug to automatically update with the uploaded image",
        },
        slider_id: {
          type: "string",
          description: "Optional slider ID to automatically update with the uploaded image",
        },
        filename_hint: {
          type: "string",
          description: "Optional filename label hint",
        },
      },
    },
  },
  {
    name: "list_media_assets",
    description:
      "List all ready-to-use local image assets in SMFTA SHOP (/assets/* and /images/products/*) so you can inspect or attach existing product and banner images.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Optional substring filter for asset paths" },
      },
    },
  },

  // ============ WALLET TOP-UPS & REFUNDS ============
  {
    name: "list_wallet_topups",
    description:
      "List customer Add Money / wallet top-up requests with payment method, amount, sender number, TrxID, and status.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", description: "Optional status filter: pending, approved, rejected" },
        limit: { type: "number", description: "Max rows (default 30, max 100)" },
      },
    },
  },
  {
    name: "process_wallet_topup",
    description:
      "Approve or reject a customer wallet top-up request. Approving atomically credits the customer's wallet balance and records a wallet_transactions audit entry.",
    inputSchema: {
      type: "object",
      required: ["topup_id", "decision"],
      properties: {
        topup_id: { type: "string", description: "Wallet top-up request ID" },
        decision: { type: "string", enum: ["approve", "reject"] },
        admin_note: { type: "string", description: "Optional approval or rejection reason" },
      },
    },
  },
  {
    name: "list_wallet_refunds",
    description: "List customer wallet refund requests.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "process_wallet_refund",
    description:
      "Approve or reject a customer wallet refund request. Approving credits the refund amount back to the customer's wallet.",
    inputSchema: {
      type: "object",
      required: ["refund_id", "decision"],
      properties: {
        refund_id: { type: "string" },
        decision: { type: "string", enum: ["approve", "reject"] },
        admin_note: { type: "string" },
      },
    },
  },

  // ============ REDEEM CODES, OFFERS & FAQS ============
  {
    name: "list_redeem_codes",
    description: "List all store redeem / voucher codes.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "manage_redeem_code",
    description: "Create, update, or delete a store redeem / voucher code.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "string" },
        code: { type: "string" },
        amount: { type: "number", description: "Discount or credit amount in BDT" },
        discount_type: { type: "string", enum: ["fixed", "percent"] },
        max_uses: { type: "number" },
        is_active: { type: "boolean" },
      },
    },
  },
  {
    name: "list_offers",
    description: "List special promotional offers.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "manage_offer",
    description: "Create, update, or delete a promotional offer.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        badge: { type: "string" },
        link_url: { type: "string" },
        is_active: { type: "boolean" },
      },
    },
  },
  {
    name: "list_faqs",
    description: "List storefront Frequently Asked Questions (FAQs).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "manage_faq",
    description: "Create, update, or delete a storefront FAQ entry.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "string" },
        question: { type: "string" },
        answer: { type: "string" },
        sort_order: { type: "number" },
        is_active: { type: "boolean" },
      },
    },
  },

  // ============ MAINTENANCE, BRANDING & AI CONTROL ============
  {
    name: "get_maintenance_status",
    description: "Read current storefront maintenance mode status, note, image_url, and scheduled end time.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "set_maintenance_mode",
    description: "Turn storefront maintenance mode ON or OFF with optional custom message and end timestamp.",
    inputSchema: {
      type: "object",
      required: ["enabled"],
      properties: {
        enabled: { type: "boolean" },
        note: { type: "string" },
        image_url: { type: "string" },
        ends_at: { type: "string", description: "Optional ISO-8601 timestamp" },
      },
    },
  },
  {
    name: "get_branding_settings",
    description: "Read SMFTA SHOP branding settings (site_name, primary_color, logo_url, favicon_url, support contacts).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "update_branding_settings",
    description: "Update SMFTA SHOP branding settings (site_name, primary_color, logo_url, favicon_url, support_whatsapp, support_telegram, support_email).",
    inputSchema: {
      type: "object",
      properties: {
        site_name: { type: "string" },
        primary_color: { type: "string" },
        logo_url: { type: "string" },
        favicon_url: { type: "string" },
        support_whatsapp: { type: "string" },
        support_telegram: { type: "string" },
        support_email: { type: "string" },
      },
    },
  },
  {
    name: "list_ai_providers_status",
    description:
      "Inspect Website AI and Admin AI provider chains (labels, models, active state, cooldown status, last error). Never exposes raw API keys.",
    inputSchema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["all", "website", "admin"] },
      },
    },
  },
  {
    name: "update_ai_prompt",
    description: "Update the custom system prompt for Website AI or Admin AI.",
    inputSchema: {
      type: "object",
      required: ["scope", "prompt"],
      properties: {
        scope: { type: "string", enum: ["website", "admin"] },
        prompt: { type: "string" },
      },
    },
  },
  {
    name: "reset_ai_provider_cooldowns",
    description:
      "Clear stuck rate-limit cooldowns and error states on Website AI and/or Admin AI providers so AI chat recovers immediately.",
    inputSchema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["all", "website", "admin"] },
      },
    },
  },
  {
    name: "sync_database_to_supabase",
    description:
      "Trigger a live database sync from the store server to the configured Primary Supabase database and report connection status.",
    inputSchema: {
      type: "object",
      properties: {
        tables: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of specific tables to sync (syncs all store tables if omitted)",
        },
      },
    },
  },

  // ============ DIAGNOSTICS, ERROR LOGS & AUTO-FIX ============
  {
    name: "run_system_health_check",
    description:
      "Run a comprehensive website & admin panel health diagnostic scan: checks broken/missing product images, products with zero/invalid variants, orphan categories, inactive payment gateways, stuck AI provider cooldowns, maintenance mode status, pending queues, and Supabase sync health.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_system_error_logs",
    description:
      "Fetch recent error entries, failed admin/MCP actions, and AI provider errors so you can diagnose and repair website or admin panel problems.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max entries to return (default 40, max 150)" },
      },
    },
  },
  {
    name: "auto_fix_store_issues",
    description:
      "Automatically repair detected website & admin panel issues safely: fixes missing/broken product images, adds missing/invalid product variants & packages, repairs orphan category links, clears stuck AI provider cooldowns, turns off expired maintenance mode, and syncs repaired data to Supabase.",
    inputSchema: {
      type: "object",
      properties: {
        dry_run: {
          type: "boolean",
          description: "If true, previews all fixes without modifying data (default false)",
        },
        fix_expired_maintenance: {
          type: "boolean",
          description: "If true, disables maintenance mode when ends_at is already in the past (default true)",
        },
      },
    },
  },

  // ============ AUDITED GENERAL STORE DB READ/WRITE ============
  {
    name: "admin_db_read",
    description:
      "Read rows from any non-secret SMFTA SHOP store table (e.g. products, orders, categories, sliders, coupons, notices, offers, faqs, wallet_topups, support_tickets). Secret credential tables and private app_config keys are strictly blocked.",
    inputSchema: {
      type: "object",
      required: ["table"],
      properties: {
        table: { type: "string" },
        search: { type: "string", description: "Optional case-insensitive text filter across row fields" },
        limit: { type: "number", description: "Max rows (default 30, max 100)" },
      },
    },
  },
  {
    name: "admin_db_mutate",
    description:
      "Insert, update, or delete a record in any non-secret SMFTA SHOP store table with full audit logging and Supabase sync. Secret tables and private keys are strictly blocked.",
    inputSchema: {
      type: "object",
      required: ["table", "action"],
      properties: {
        table: { type: "string" },
        action: { type: "string", enum: ["insert", "update", "delete"] },
        id: { type: "string", description: "Record ID (required for update and delete)" },
        data: { type: "object", description: "Fields to insert or update" },
      },
    },
  },
];

export async function executeExtendedInboundMcpTool(
  name: string,
  args: Record<string, unknown>,
  now: string,
): Promise<{ ok: boolean; data?: unknown; error?: string } | null> {
  switch (name) {
    case "generate_product_image": {
      const prompt = String(args.prompt ?? "").trim();
      const productIdOrSlug = String(args.product_id_or_slug ?? "").trim();
      const sliderId = String(args.slider_id ?? "").trim();
      const filenameHint = String(args.filename_hint ?? productIdOrSlug ?? "product-ai").trim();
      if (!prompt || prompt.length < 4) {
        return { ok: false, error: "A descriptive visual prompt (min 4 characters) is required." };
      }

      const { loadAiChain } = await import("@/lib/ai-chain.server");
      const chain = await loadAiChain("admin");
      const generators = chain.filter(
        (c) => c.apiKey && (IMAGE_PROVIDER_MODELS as Record<string, string>)[c.provider],
      );
      if (generators.length === 0) {
        return {
          ok: false,
          error:
            "No Google Gemini or OpenAI image key is configured under Admin AI (/admin/ai-settings). " +
            "You can either add a Google/OpenAI Admin AI key there, OR generate the image on your side and attach it immediately via upload_product_image(base64, product_id_or_slug).",
        };
      }

      let lastErr: unknown = null;
      for (const candidate of generators) {
        try {
          const kind = candidate.provider as ImageProviderKind;
          const modelId = IMAGE_PROVIDER_MODELS[kind];
          const model =
            kind === "google"
              ? createGoogleGenerativeAI({ apiKey: candidate.apiKey }).image(modelId)
              : createOpenAI({ apiKey: candidate.apiKey }).image(modelId);
          const { image } = await generateImage({
            model,
            prompt,
            maxRetries: 1,
          });
          const rawBytes = image.uint8Array;
          if (!rawBytes?.length) throw new Error("Provider returned empty image bytes.");
          const saved = await persistUploadedImage(rawBytes, filenameHint);
          const attached = attachImageToTarget(saved.url, productIdOrSlug, sliderId, now);
          recordExtendedAudit(
            "generate_product_image",
            { prompt: prompt.slice(0, 120), product_id_or_slug: productIdOrSlug, slider_id: sliderId },
            "ok",
            `Generated image via ${kind} (${saved.url})`,
          );
          saveStoreNow();
          await flushSupabase(["products", "sliders", "admin_assistant_audit"]);
          return {
            ok: true,
            data: {
              image_url: saved.url,
              mime: saved.mime,
              bytes: saved.bytes,
              storage: saved.storage,
              provider: kind,
              ...attached,
            },
          };
        } catch (e) {
          lastErr = e;
        }
      }

      const errMsg = lastErr instanceof Error ? lastErr.message : String(lastErr ?? "Image generation failed");
      recordExtendedAudit("generate_product_image", { prompt: prompt.slice(0, 100) }, "error", errMsg);
      return { ok: false, error: `Image generation failed: ${errMsg}` };
    }

    case "upload_product_image": {
      const rawBase64 = String(args.base64 ?? "").trim();
      const sourceUrl = String(args.source_url ?? "").trim();
      const productIdOrSlug = String(args.product_id_or_slug ?? "").trim();
      const sliderId = String(args.slider_id ?? "").trim();
      const filenameHint = String(args.filename_hint ?? productIdOrSlug ?? "upload").trim();

      if (!rawBase64 && !sourceUrl) {
        return { ok: false, error: "Provide either base64 image data or an https:// source_url." };
      }

      let bytes: Uint8Array;
      try {
        if (rawBase64) {
          const stripped = rawBase64.replace(/^data:image\/[a-z0-9+.-]+;base64,/i, "").replace(/\s+/g, "");
          if (stripped.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64) {
            return { ok: false, error: "Image payload exceeds 5MB limit." };
          }
          bytes = new Uint8Array(Buffer.from(stripped, "base64"));
        } else {
          let parsed: URL;
          try {
            parsed = new URL(sourceUrl);
          } catch {
            return { ok: false, error: "Invalid source_url." };
          }
          if (parsed.protocol !== "https:") {
            return { ok: false, error: "Only HTTPS image URLs are allowed." };
          }
          if (isPrivateOrBlockedHost(parsed.hostname)) {
            return { ok: false, error: "Blocked private or internal host in source_url." };
          }
          const resp = await fetch(parsed.toString(), {
            signal: AbortSignal.timeout(12_000),
            headers: { Accept: "image/*" },
          });
          if (!resp.ok) {
            return { ok: false, error: `Failed to fetch source_url (HTTP ${resp.status}).` };
          }
          const arrBuf = await resp.arrayBuffer();
          if (arrBuf.byteLength > MAX_IMAGE_BYTES) {
            return { ok: false, error: "Remote image exceeds 5MB limit." };
          }
          bytes = new Uint8Array(arrBuf);
        }

        const saved = await persistUploadedImage(bytes, filenameHint);
        const attached = attachImageToTarget(saved.url, productIdOrSlug, sliderId, now);
        recordExtendedAudit(
          "upload_product_image",
          {
            source_url: sourceUrl || undefined,
            has_base64: Boolean(rawBase64),
            product_id_or_slug: productIdOrSlug || undefined,
            slider_id: sliderId || undefined,
          },
          "ok",
          `Uploaded image (${saved.url}) -> ${attached.attached_to ?? "unattached"}`,
        );
        saveStoreNow();
        await flushSupabase(["products", "sliders", "admin_assistant_audit"]);
        return {
          ok: true,
          data: {
            image_url: saved.url,
            mime: saved.mime,
            bytes: saved.bytes,
            storage: saved.storage,
            ...attached,
          },
        };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : "Image upload failed." };
      }
    }

    case "list_media_assets": {
      const search = String(args.search ?? "").trim().toLowerCase();
      const assets = listLocalPublicImages().filter((p) =>
        search ? p.toLowerCase().includes(search) : true,
      );
      return { ok: true, data: { count: assets.length, assets } };
    }

    case "list_wallet_topups": {
      const status = String(args.status ?? "").trim().toLowerCase();
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
      const profilesById = new Map(getTableRows("profiles").map((p) => [p.id, p]));
      const rows = getTableRows("wallet_topups")
        .filter((t) => (!status ? true : String(t.status ?? "").toLowerCase() === status))
        .slice(0, limit)
        .map((t) => {
          const u = profilesById.get(t.user_id);
          return {
            ...t,
            user_email: u?.email ?? t.user_email ?? null,
            user_name: u?.full_name ?? u?.name ?? null,
          };
        });
      return { ok: true, data: { count: rows.length, wallet_topups: rows } };
    }

    case "process_wallet_topup": {
      const topupId = String(args.topup_id ?? "").trim();
      const decision = String(args.decision ?? "").trim().toLowerCase();
      const adminNote = String(args.admin_note ?? "").trim();
      if (!topupId || (decision !== "approve" && decision !== "reject")) {
        return { ok: false, error: "Valid topup_id and decision ('approve' or 'reject') are required." };
      }
      const topups = getTableRows("wallet_topups");
      const target = topups.find((t) => String(t.id ?? "") === topupId);
      if (!target) return { ok: false, error: "Wallet top-up request not found." };
      if (String(target.status ?? "").toLowerCase() === "approved") {
        return { ok: false, error: "This wallet top-up is already approved." };
      }

      if (decision === "reject") {
        target.status = "rejected";
        target.admin_note = adminNote || "Rejected by Admin MCP";
        target.updated_at = now;
        recordExtendedAudit("process_wallet_topup", args, "ok", `Rejected top-up ${topupId}`);
        saveStoreNow();
        await flushSupabase(["wallet_topups", "admin_assistant_audit"]);
        return { ok: true, data: { topup: target } };
      }

      const amount = Number(target.amount ?? 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        return { ok: false, error: "Invalid top-up amount." };
      }
      const profiles = getTableRows("profiles");
      const user = profiles.find((p) => String(p.id ?? "") === String(target.user_id ?? ""));
      if (!user) return { ok: false, error: "Customer profile for this top-up was not found." };

      const prevBalance = Number(user.balance ?? 0) || 0;
      const newBalance = prevBalance + amount;
      user.balance = newBalance;
      user.updated_at = now;
      target.status = "approved";
      target.admin_note = adminNote || "Approved via Admin MCP";
      target.approved_at = now;
      target.updated_at = now;

      getTableRows("wallet_transactions").unshift({
        id: randomUUID(),
        user_id: user.id,
        type: "credit",
        amount,
        balance_after: newBalance,
        description: `Add Money Approved (${target.payment_method ?? target.method ?? "Manual"} · ${target.trx_id ?? topupId.slice(0, 8)})`,
        created_at: now,
      });

      recordExtendedAudit(
        "process_wallet_topup",
        args,
        "ok",
        `Approved top-up ${topupId} (+৳${amount} to ${user.email ?? user.id})`,
      );
      saveStoreNow();
      await flushSupabase(["wallet_topups", "profiles", "wallet_transactions", "admin_assistant_audit"]);
      return {
        ok: true,
        data: {
          topup: target,
          user_id: user.id,
          previous_balance: prevBalance,
          new_balance: newBalance,
        },
      };
    }

    case "list_wallet_refunds": {
      const status = String(args.status ?? "").trim().toLowerCase();
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
      const rows = getTableRows("wallet_refunds")
        .filter((r) => (!status ? true : String(r.status ?? "").toLowerCase() === status))
        .slice(0, limit);
      return { ok: true, data: { count: rows.length, wallet_refunds: rows } };
    }

    case "process_wallet_refund": {
      const refundId = String(args.refund_id ?? "").trim();
      const decision = String(args.decision ?? "").trim().toLowerCase();
      const adminNote = String(args.admin_note ?? "").trim();
      const target = getTableRows("wallet_refunds").find((r) => String(r.id ?? "") === refundId);
      if (!target) return { ok: false, error: "Refund request not found." };
      if (String(target.status ?? "").toLowerCase() === "approved") {
        return { ok: false, error: "Refund request is already approved." };
      }

      if (decision === "reject") {
        target.status = "rejected";
        target.admin_note = adminNote || "Rejected via Admin MCP";
        target.updated_at = now;
        recordExtendedAudit("process_wallet_refund", args, "ok", `Rejected refund ${refundId}`);
        saveStoreNow();
        await flushSupabase(["wallet_refunds", "admin_assistant_audit"]);
        return { ok: true, data: { refund: target } };
      }

      const amount = Number(target.amount ?? 0);
      const user = getTableRows("profiles").find((p) => String(p.id ?? "") === String(target.user_id ?? ""));
      if (user && Number.isFinite(amount) && amount > 0) {
        const nextBal = (Number(user.balance ?? 0) || 0) + amount;
        user.balance = nextBal;
        user.updated_at = now;
        getTableRows("wallet_transactions").unshift({
          id: randomUUID(),
          user_id: user.id,
          type: "credit",
          amount,
          balance_after: nextBal,
          description: `Refund Approved (${refundId.slice(0, 8)})`,
          created_at: now,
        });
      }
      target.status = "approved";
      target.admin_note = adminNote || "Approved via Admin MCP";
      target.updated_at = now;
      recordExtendedAudit("process_wallet_refund", args, "ok", `Approved refund ${refundId}`);
      saveStoreNow();
      await flushSupabase(["wallet_refunds", "profiles", "wallet_transactions", "admin_assistant_audit"]);
      return { ok: true, data: { refund: target } };
    }

    case "list_redeem_codes": {
      return { ok: true, data: { redeem_codes: getTableRows("redeem_codes") } };
    }

    case "manage_redeem_code": {
      const action = String(args.action ?? "");
      const list = getTableRows("redeem_codes");
      if (action === "create") {
        const code = String(args.code ?? "").trim().toUpperCase();
        const amount = Number(args.amount);
        if (!code || !Number.isFinite(amount) || amount <= 0) {
          return { ok: false, error: "Valid code and positive amount are required." };
        }
        const row = {
          id: randomUUID(),
          code,
          amount,
          discount_value: amount,
          discount_type: args.discount_type === "percent" ? "percent" : "fixed",
          max_uses: Number(args.max_uses ?? 1) || 1,
          used_count: 0,
          is_active: args.is_active !== false,
          status: args.is_active !== false ? "active" : "inactive",
          created_at: now,
          updated_at: now,
        };
        list.unshift(row);
        recordExtendedAudit("manage_redeem_code", args, "ok", `Created redeem code ${code}`);
        saveStoreNow();
        await flushSupabase(["redeem_codes", "admin_assistant_audit"]);
        return { ok: true, data: { redeem_code: row } };
      }
      const idx = list.findIndex(
        (r) =>
          r.id === args.id ||
          (args.code && String(r.code ?? "").toUpperCase() === String(args.code).toUpperCase()),
      );
      if (idx < 0) return { ok: false, error: "Redeem code not found." };
      if (action === "delete") {
        const [removed] = list.splice(idx, 1);
        recordExtendedAudit("manage_redeem_code", args, "ok", `Deleted redeem code ${removed?.code}`);
        saveStoreNow();
        await flushSupabase(["redeem_codes", "admin_assistant_audit"]);
        return { ok: true, data: { deleted_id: removed?.id, code: removed?.code } };
      }
      const target = list[idx]!;
      if (typeof args.amount === "number" && args.amount > 0) {
        target.amount = args.amount;
        target.discount_value = args.amount;
      }
      if (typeof args.max_uses === "number") target.max_uses = args.max_uses;
      if (typeof args.is_active === "boolean") {
        target.is_active = args.is_active;
        target.status = args.is_active ? "active" : "inactive";
      }
      target.updated_at = now;
      recordExtendedAudit("manage_redeem_code", args, "ok", `Updated redeem code ${target.code}`);
      saveStoreNow();
      await flushSupabase(["redeem_codes", "admin_assistant_audit"]);
      return { ok: true, data: { redeem_code: target } };
    }

    case "list_offers": {
      return { ok: true, data: { offers: getTableRows("offers") } };
    }

    case "manage_offer": {
      const action = String(args.action ?? "");
      const list = getTableRows("offers");
      if (action === "create") {
        const title = String(args.title ?? "").trim();
        if (!title) return { ok: false, error: "Offer title is required." };
        const row = {
          id: randomUUID(),
          title,
          description: String(args.description ?? "").trim(),
          badge: String(args.badge ?? "HOT").trim(),
          link_url: String(args.link_url ?? "/shop").trim(),
          is_active: args.is_active !== false,
          created_at: now,
          updated_at: now,
        };
        list.unshift(row);
        recordExtendedAudit("manage_offer", args, "ok", `Created offer "${title}"`);
        saveStoreNow();
        await flushSupabase(["offers", "admin_assistant_audit"]);
        return { ok: true, data: { offer: row } };
      }
      const idx = list.findIndex((o) => o.id === args.id);
      if (idx < 0) return { ok: false, error: "Offer not found." };
      if (action === "delete") {
        const [removed] = list.splice(idx, 1);
        recordExtendedAudit("manage_offer", args, "ok", `Deleted offer ${removed?.id}`);
        saveStoreNow();
        await flushSupabase(["offers", "admin_assistant_audit"]);
        return { ok: true, data: { deleted_id: removed?.id } };
      }
      const target = list[idx]!;
      if (typeof args.title === "string") target.title = args.title.trim();
      if (typeof args.description === "string") target.description = args.description.trim();
      if (typeof args.badge === "string") target.badge = args.badge.trim();
      if (typeof args.link_url === "string") target.link_url = args.link_url.trim();
      if (typeof args.is_active === "boolean") target.is_active = args.is_active;
      target.updated_at = now;
      recordExtendedAudit("manage_offer", args, "ok", `Updated offer ${target.id}`);
      saveStoreNow();
      await flushSupabase(["offers", "admin_assistant_audit"]);
      return { ok: true, data: { offer: target } };
    }

    case "list_faqs": {
      return { ok: true, data: { faqs: getTableRows("faqs") } };
    }

    case "manage_faq": {
      const action = String(args.action ?? "");
      const list = getTableRows("faqs");
      if (action === "create") {
        const question = String(args.question ?? "").trim();
        const answer = String(args.answer ?? "").trim();
        if (!question || !answer) return { ok: false, error: "Both question and answer are required." };
        const row = {
          id: randomUUID(),
          question,
          answer,
          sort_order: typeof args.sort_order === "number" ? args.sort_order : list.length + 1,
          is_active: args.is_active !== false,
          created_at: now,
          updated_at: now,
        };
        list.push(row);
        recordExtendedAudit("manage_faq", args, "ok", `Created FAQ "${question.slice(0, 60)}"`);
        saveStoreNow();
        await flushSupabase(["faqs", "admin_assistant_audit"]);
        return { ok: true, data: { faq: row } };
      }
      const idx = list.findIndex((f) => f.id === args.id);
      if (idx < 0) return { ok: false, error: "FAQ not found." };
      if (action === "delete") {
        const [removed] = list.splice(idx, 1);
        recordExtendedAudit("manage_faq", args, "ok", `Deleted FAQ ${removed?.id}`);
        saveStoreNow();
        await flushSupabase(["faqs", "admin_assistant_audit"]);
        return { ok: true, data: { deleted_id: removed?.id } };
      }
      const target = list[idx]!;
      if (typeof args.question === "string") target.question = args.question.trim();
      if (typeof args.answer === "string") target.answer = args.answer.trim();
      if (typeof args.sort_order === "number") target.sort_order = args.sort_order;
      if (typeof args.is_active === "boolean") target.is_active = args.is_active;
      target.updated_at = now;
      recordExtendedAudit("manage_faq", args, "ok", `Updated FAQ ${target.id}`);
      saveStoreNow();
      await flushSupabase(["faqs", "admin_assistant_audit"]);
      return { ok: true, data: { faq: target } };
    }

    case "get_maintenance_status": {
      const rows = getTableRows("maintenance_settings");
      const current = rows[0] ?? { enabled: false, note: "", image_url: null, ends_at: null };
      return { ok: true, data: { maintenance: current } };
    }

    case "set_maintenance_mode": {
      const enabled = Boolean(args.enabled);
      const rows = getTableRows("maintenance_settings");
      const current = rows[0];
      if (current) {
        current.enabled = enabled;
        if (typeof args.note === "string") current.note = args.note.trim();
        if (typeof args.image_url === "string") current.image_url = args.image_url.trim() || null;
        if (typeof args.ends_at === "string") current.ends_at = args.ends_at.trim() || null;
        current.updated_at = now;
      } else {
        rows.push({
          id: "singleton",
          enabled,
          note: typeof args.note === "string" ? args.note.trim() : "",
          image_url: typeof args.image_url === "string" ? args.image_url.trim() || null : null,
          ends_at: typeof args.ends_at === "string" ? args.ends_at.trim() || null : null,
          updated_at: now,
        });
      }
      recordExtendedAudit("set_maintenance_mode", args, "ok", `Maintenance enabled=${enabled}`);
      saveStoreNow();
      await flushSupabase(["maintenance_settings", "admin_assistant_audit"]);
      return { ok: true, data: { maintenance: rows[0] } };
    }

    case "get_branding_settings": {
      const branding = getTableRows("site_branding")[0] ?? {};
      const cfg = getTableRows("app_config").filter(
        (r) =>
          ["site_name", "support_whatsapp", "support_telegram", "support_email", "primary_color"].includes(
            String(r.key),
          ),
      );
      const extras: Record<string, unknown> = {};
      for (const r of cfg) extras[String(r.key)] = r.value;
      return { ok: true, data: { branding, contact_settings: extras } };
    }

    case "update_branding_settings": {
      const rows = getTableRows("site_branding");
      const target = rows[0] ?? { id: "default", site_name: "SMFTA SHOP", created_at: now };
      if (!rows[0]) rows.push(target);
      if (typeof args.site_name === "string" && args.site_name.trim()) {
        target.site_name = args.site_name.trim();
      }
      if (typeof args.primary_color === "string" && /^#[0-9a-f]{3,8}$/i.test(args.primary_color.trim())) {
        target.primary_color = args.primary_color.trim();
      }
      if (typeof args.logo_url === "string") target.logo_url = args.logo_url.trim();
      if (typeof args.favicon_url === "string") target.favicon_url = args.favicon_url.trim();
      target.updated_at = now;

      const appCfg = getTableRows("app_config");
      for (const key of ["support_whatsapp", "support_telegram", "support_email"] as const) {
        if (typeof args[key] === "string") {
          const existing = appCfg.find((r) => r.key === key);
          if (existing) {
            existing.value = args[key]!.toString().trim();
            existing.updated_at = now;
          } else {
            appCfg.unshift({
              key,
              value: args[key]!.toString().trim(),
              is_public: true,
              created_at: now,
              updated_at: now,
            });
          }
        }
      }

      recordExtendedAudit("update_branding_settings", args, "ok", "Updated branding settings");
      saveStoreNow();
      await flushSupabase(["site_branding", "app_config", "admin_assistant_audit"]);
      return { ok: true, data: { branding: target } };
    }

    case "list_ai_providers_status": {
      const scope = String(args.scope ?? "all").toLowerCase();
      const providers = getTableRows("ai_api_keys")
        .filter((k) => scope === "all" || String(k.ai_scope ?? "website").toLowerCase() === scope)
        .map((k) => ({
          id: k.id,
          label: k.label ?? k.provider ?? "Provider",
          ai_scope: k.ai_scope ?? "website",
          provider_kind: k.provider_kind ?? k.provider ?? "custom",
          active_model: k.active_model ?? k.default_model ?? null,
          is_active: Boolean(k.is_active),
          priority: Number(k.priority ?? 100),
          chain_status: k.chain_status ?? "ready",
          cooldown_until: k.cooldown_until ?? null,
          last_error: k.last_error ?? null,
          last_checked_at: k.last_checked_at ?? null,
        }));
      return { ok: true, data: { count: providers.length, providers } };
    }

    case "update_ai_prompt": {
      const scope = String(args.scope ?? "").toLowerCase();
      const prompt = String(args.prompt ?? "").trim();
      if ((scope !== "website" && scope !== "admin") || !prompt) {
        return { ok: false, error: "Valid scope ('website' or 'admin') and non-empty prompt are required." };
      }
      const key = scope === "admin" ? "admin_ai_system_prompt" : "website_ai_system_prompt";
      const rows = getTableRows("app_config");
      const existing = rows.find((r) => r.key === key);
      if (existing) {
        existing.value = prompt;
        existing.updated_at = now;
      } else {
        rows.unshift({ key, value: prompt, is_public: false, created_at: now, updated_at: now });
      }
      recordExtendedAudit("update_ai_prompt", { scope, length: prompt.length }, "ok", `Updated ${scope} AI prompt`);
      saveStoreNow();
      await flushSupabase(["app_config", "admin_assistant_audit"]);
      return { ok: true, data: { scope, key, length: prompt.length } };
    }

    case "reset_ai_provider_cooldowns": {
      const scope = String(args.scope ?? "all").toLowerCase();
      const rows = getTableRows("ai_api_keys");
      let resetCount = 0;
      for (const r of rows) {
        if (scope !== "all" && String(r.ai_scope ?? "website").toLowerCase() !== scope) continue;
        if (r.cooldown_until || r.last_error || r.chain_status === "cooldown" || r.chain_status === "error") {
          r.cooldown_until = null;
          r.last_error = null;
          r.chain_status = "ready";
          r.updated_at = now;
          resetCount++;
        }
      }
      recordExtendedAudit("reset_ai_provider_cooldowns", { scope }, "ok", `Reset ${resetCount} provider cooldowns`);
      saveStoreNow();
      await flushSupabase(["ai_api_keys", "admin_assistant_audit"]);
      return { ok: true, data: { scope, reset_count: resetCount } };
    }

    case "sync_database_to_supabase": {
      const cfg = getActivePrimarySupabaseConfig();
      if (!cfg) {
        return {
          ok: false,
          error:
            "Primary Supabase is not configured yet. Configure Supabase URL & Service Role Key in /admin/database first.",
        };
      }
      const tables = Array.isArray(args.tables)
        ? args.tables.map((t) => String(t).trim()).filter(Boolean)
        : undefined;
      const syncResult = await syncStoreToPrimarySupabase(tables);
      recordExtendedAudit(
        "sync_database_to_supabase",
        { tables: tables ?? "all" },
        "ok",
        "Synced store database to Primary Supabase",
      );
      return {
        ok: true,
        data: {
          supabase_url: cfg.url,
          sync_result: syncResult,
        },
      };
    }

    case "run_system_health_check": {
      const products = getTableRows("products").filter((p) => !p.deleted_at);
      const variants = getTableRows("product_variants");
      const categories = getTableRows("categories");
      const gateways = getTableRows("payment_methods");
      const aiKeys = getTableRows("ai_api_keys");
      const orders = getTableRows("orders");
      const topups = getTableRows("wallet_topups");
      const tickets = getTableRows("support_tickets");
      const maintenance = getTableRows("maintenance_settings")[0];

      const catIds = new Set(categories.map((c) => String(c.id ?? "")));
      const catSlugs = new Set(categories.map((c) => String(c.slug ?? "").toLowerCase()));

      const brokenImageProducts: Array<{ id: string; slug: string; name: string; image: unknown }> = [];
      const zeroVariantProducts: Array<{ id: string; slug: string; name: string }> = [];
      const orphanCategoryProducts: Array<{ id: string; slug: string; name: string; category_key: unknown }> = [];

      for (const p of products) {
        const img = p.image ?? p.image_url;
        if (isLocalAssetMissing(img)) {
          brokenImageProducts.push({
            id: String(p.id),
            slug: String(p.slug ?? ""),
            name: String(p.name ?? ""),
            image: img ?? null,
          });
        }
        const pVars = variants.filter((v) => v.product_id === p.id);
        const hasPkg = Array.isArray(p.packages) && p.packages.length > 0;
        if (pVars.length === 0 && !hasPkg) {
          zeroVariantProducts.push({
            id: String(p.id),
            slug: String(p.slug ?? ""),
            name: String(p.name ?? ""),
          });
        }
        const catValid =
          (p.category_id && catIds.has(String(p.category_id))) ||
          (p.category_key && catSlugs.has(String(p.category_key).toLowerCase()));
        if (!catValid) {
          orphanCategoryProducts.push({
            id: String(p.id),
            slug: String(p.slug ?? ""),
            name: String(p.name ?? ""),
            category_key: p.category_key ?? null,
          });
        }
      }

      const activeGateways = gateways.filter((g) => g.is_active !== false);
      const cooledProviders = aiKeys.filter(
        (k) => k.cooldown_until || k.chain_status === "cooldown" || k.chain_status === "error",
      );

      const issues: Array<{ code: string; severity: "high" | "medium" | "low"; message: string; auto_fixable: boolean }> = [];
      if (brokenImageProducts.length > 0) {
        issues.push({
          code: "BROKEN_PRODUCT_IMAGES",
          severity: "medium",
          message: `${brokenImageProducts.length} product(s) have missing or broken local image paths.`,
          auto_fixable: true,
        });
      }
      if (zeroVariantProducts.length > 0) {
        issues.push({
          code: "MISSING_PRODUCT_VARIANTS",
          severity: "high",
          message: `${zeroVariantProducts.length} product(s) have no purchasable packages/variants.`,
          auto_fixable: true,
        });
      }
      if (orphanCategoryProducts.length > 0) {
        issues.push({
          code: "ORPHAN_PRODUCT_CATEGORIES",
          severity: "medium",
          message: `${orphanCategoryProducts.length} product(s) point to missing categories.`,
          auto_fixable: true,
        });
      }
      if (cooledProviders.length > 0) {
        issues.push({
          code: "AI_PROVIDERS_IN_COOLDOWN",
          severity: "medium",
          message: `${cooledProviders.length} AI provider(s) are currently in cooldown or error state.`,
          auto_fixable: true,
        });
      }
      if (activeGateways.length === 0) {
        issues.push({
          code: "NO_ACTIVE_PAYMENT_GATEWAY",
          severity: "high",
          message: "No active payment gateway is enabled for customer payments.",
          auto_fixable: false,
        });
      }
      if (maintenance?.enabled === true) {
        issues.push({
          code: "MAINTENANCE_MODE_ACTIVE",
          severity: "medium",
          message: "Storefront maintenance mode is currently ENABLED (customers cannot browse).",
          auto_fixable: Boolean(maintenance.ends_at && Date.parse(String(maintenance.ends_at)) < Date.now()),
        });
      }

      const penalty = issues.reduce(
        (sum, i) => sum + (i.severity === "high" ? 20 : i.severity === "medium" ? 10 : 5),
        0,
      );
      const healthScore = Math.max(0, 100 - penalty);

      return {
        ok: true,
        data: {
          health_score: healthScore,
          status: healthScore >= 90 ? "healthy" : healthScore >= 70 ? "degraded" : "needs_attention",
          checked_at: now,
          supabase_primary_connected: Boolean(getActivePrimarySupabaseConfig()),
          maintenance_enabled: Boolean(maintenance?.enabled),
          issues,
          details: {
            total_products: products.length,
            broken_image_products: brokenImageProducts.slice(0, 20),
            zero_variant_products: zeroVariantProducts.slice(0, 20),
            orphan_category_products: orphanCategoryProducts.slice(0, 20),
            active_payment_gateways: activeGateways.length,
            cooled_ai_providers: cooledProviders.map((k) => ({
              id: k.id,
              label: k.label,
              ai_scope: k.ai_scope,
              last_error: k.last_error,
            })),
            pending_orders: orders.filter((o) => o.status === "pending" || o.status === "processing").length,
            pending_wallet_topups: topups.filter((t) => t.status === "pending").length,
            open_support_tickets: tickets.filter((t) => t.status !== "resolved" && t.status !== "closed").length,
          },
        },
      };
    }

    case "get_system_error_logs": {
      const limit = Math.min(150, Math.max(1, Number(args.limit) || 40));
      const auditErrors = getTableRows("admin_assistant_audit")
        .filter((r) => r.outcome === "error")
        .slice(0, limit);
      const activityErrors = getTableRows("activity_log")
        .filter((r) => /error|fail|crash|exception/i.test(JSON.stringify(r)))
        .slice(0, limit);
      const aiErrors = getTableRows("ai_api_keys")
        .filter((k) => k.last_error)
        .map((k) => ({
          id: k.id,
          label: k.label,
          ai_scope: k.ai_scope,
          last_error: k.last_error,
          cooldown_until: k.cooldown_until ?? null,
        }));
      return {
        ok: true,
        data: {
          audit_errors: auditErrors,
          activity_errors: activityErrors,
          ai_provider_errors: aiErrors,
        },
      };
    }

    case "auto_fix_store_issues": {
      const dryRun = Boolean(args.dry_run);
      const fixExpiredMaintenance = args.fix_expired_maintenance !== false;
      const products = getTableRows("products").filter((p) => !p.deleted_at);
      const variants = getTableRows("product_variants");
      const categories = getTableRows("categories");
      const aiKeys = getTableRows("ai_api_keys");
      const maintenanceRows = getTableRows("maintenance_settings");

      const defaultCategory = categories[0] ?? null;
      const catIds = new Set(categories.map((c) => String(c.id ?? "")));
      const catSlugs = new Set(categories.map((c) => String(c.slug ?? "").toLowerCase()));
      const availableAssets = listLocalPublicImages();
      const safeFallbackImg =
        availableAssets.find((a) => a.includes("ff-uid") || a.includes("ai-subscriptions")) ??
        availableAssets[0] ??
        "/images/products/ff-banner-wide.webp";

      const fixesApplied: Array<{ type: string; target: string; detail: string }> = [];

      for (const p of products) {
        const img = p.image ?? p.image_url;
        if (isLocalAssetMissing(img)) {
          fixesApplied.push({
            type: "product_image_repaired",
            target: String(p.slug ?? p.id),
            detail: `Replaced missing image "${String(img ?? "")}" with "${safeFallbackImg}"`,
          });
          if (!dryRun) {
            p.image = safeFallbackImg;
            p.image_url = safeFallbackImg;
            p.updated_at = now;
          }
        }

        const pVars = variants.filter((v) => v.product_id === p.id);
        const hasPkg = Array.isArray(p.packages) && p.packages.length > 0;
        if (pVars.length === 0 && !hasPkg) {
          const price = Math.max(10, Number(p.base_price ?? p.price ?? 100) || 100);
          fixesApplied.push({
            type: "product_variant_created",
            target: String(p.slug ?? p.id),
            detail: `Added default package "${p.name} — Standard" at ৳${price}`,
          });
          if (!dryRun) {
            variants.push({
              id: randomUUID(),
              product_id: p.id,
              label: `${p.name} — Standard`,
              price,
              stock: 999,
              is_active: true,
              sort_order: 1,
              created_at: now,
              updated_at: now,
            });
            p.packages = [{ label: `${p.name} — Standard`, price }];
            p.base_price = price;
            p.price = price;
            p.updated_at = now;
          }
        } else if (pVars.length > 0 && !hasPkg) {
          fixesApplied.push({
            type: "product_packages_synced",
            target: String(p.slug ?? p.id),
            detail: `Synced ${pVars.length} variants into product.packages for instant storefront display`,
          });
          if (!dryRun) {
            p.packages = pVars.map((v) => ({
              label: String(v.label ?? "Package"),
              price: Number(v.price ?? 0) || 0,
            }));
            p.updated_at = now;
          }
        }

        const catValid =
          (p.category_id && catIds.has(String(p.category_id))) ||
          (p.category_key && catSlugs.has(String(p.category_key).toLowerCase()));
        if (!catValid && defaultCategory) {
          fixesApplied.push({
            type: "orphan_category_repaired",
            target: String(p.slug ?? p.id),
            detail: `Attached product to category "${defaultCategory.slug}"`,
          });
          if (!dryRun) {
            p.category_id = defaultCategory.id;
            p.category_key = defaultCategory.slug;
            p.updated_at = now;
          }
        }

        // Ensure storefront status matches is_active
        const expectedStatus = p.is_active === false ? "inactive" : "active";
        if (p.status !== expectedStatus) {
          fixesApplied.push({
            type: "product_status_synced",
            target: String(p.slug ?? p.id),
            detail: `Normalized status to "${expectedStatus}"`,
          });
          if (!dryRun) {
            p.status = expectedStatus;
            p.updated_at = now;
          }
        }
      }

      for (const k of aiKeys) {
        if (k.cooldown_until || k.chain_status === "cooldown" || k.chain_status === "error") {
          fixesApplied.push({
            type: "ai_cooldown_cleared",
            target: String(k.label ?? k.id),
            detail: "Cleared stuck AI cooldown & error state",
          });
          if (!dryRun) {
            k.cooldown_until = null;
            k.last_error = null;
            k.chain_status = "ready";
            k.updated_at = now;
          }
        }
      }

      if (fixExpiredMaintenance && maintenanceRows[0]?.enabled === true && maintenanceRows[0]?.ends_at) {
        const endsMs = Date.parse(String(maintenanceRows[0].ends_at));
        if (Number.isFinite(endsMs) && endsMs < Date.now()) {
          fixesApplied.push({
            type: "expired_maintenance_disabled",
            target: "maintenance_settings",
            detail: "Disabled expired maintenance window automatically",
          });
          if (!dryRun) {
            maintenanceRows[0].enabled = false;
            maintenanceRows[0].updated_at = now;
          }
        }
      }

      if (!dryRun && fixesApplied.length > 0) {
        recordExtendedAudit(
          "auto_fix_store_issues",
          { dry_run: false },
          "ok",
          `Auto-fixed ${fixesApplied.length} store issue(s)`,
        );
        saveStoreNow();
        await flushSupabase([
          "products",
          "product_variants",
          "ai_api_keys",
          "maintenance_settings",
          "admin_assistant_audit",
        ]);
      }

      return {
        ok: true,
        data: {
          dry_run: dryRun,
          fixed_count: fixesApplied.length,
          fixes: fixesApplied,
        },
      };
    }

    case "admin_db_read": {
      const table = String(args.table ?? "").trim();
      if (!table || BLOCKED_DB_TABLES.has(table) || !ALLOWED_DB_TABLES.has(table)) {
        return {
          ok: false,
          error: `Table "${table}" is restricted or not available via admin_db_read.`,
        };
      }
      const search = String(args.search ?? "").trim().toLowerCase();
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
      let rows = getTableRows(table);
      if (table === "app_config") {
        rows = rows.filter((r) => !isPrivateAppConfigKey(r.key));
      }
      if (search) {
        rows = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(search));
      }
      return { ok: true, data: { table, count: Math.min(rows.length, limit), rows: rows.slice(0, limit) } };
    }

    case "admin_db_mutate": {
      const table = String(args.table ?? "").trim();
      const action = String(args.action ?? "").trim().toLowerCase();
      if (!table || BLOCKED_DB_TABLES.has(table) || !ALLOWED_DB_TABLES.has(table)) {
        return {
          ok: false,
          error: `Table "${table}" is restricted or cannot be mutated via admin_db_mutate.`,
        };
      }
      const rows = getTableRows(table);
      const data =
        args.data && typeof args.data === "object" && !Array.isArray(args.data)
          ? (args.data as Record<string, unknown>)
          : {};

      if (table === "app_config" && isPrivateAppConfigKey(String(data.key ?? args.id ?? ""))) {
        return { ok: false, error: "Private app_config keys cannot be mutated via admin_db_mutate." };
      }

      if (action === "insert") {
        const record = {
          id: typeof data.id === "string" && data.id ? data.id : randomUUID(),
          ...data,
          created_at: now,
          updated_at: now,
        };
        rows.unshift(record);
        recordExtendedAudit("admin_db_mutate", { table, action }, "ok", `Inserted into ${table}`);
        saveStoreNow();
        await flushSupabase([table, "admin_assistant_audit"]);
        return { ok: true, data: { table, action, record } };
      }

      const targetId = String(args.id ?? "").trim();
      if (!targetId) return { ok: false, error: "id is required for update/delete." };
      const idx = rows.findIndex((r) => String(r.id ?? r.key ?? "") === targetId);
      if (idx < 0) return { ok: false, error: `Record "${targetId}" not found in ${table}.` };

      if (action === "delete") {
        const [removed] = rows.splice(idx, 1);
        recordExtendedAudit("admin_db_mutate", { table, action, id: targetId }, "ok", `Deleted from ${table}`);
        saveStoreNow();
        await flushSupabase([table, "admin_assistant_audit"]);
        return { ok: true, data: { table, action, deleted: removed } };
      }

      if (action === "update") {
        const target = rows[idx]!;
        for (const [k, v] of Object.entries(data)) {
          if (k === "id" || k === "__proto__" || k === "constructor" || k === "prototype") continue;
          target[k] = v;
        }
        target.updated_at = now;
        recordExtendedAudit("admin_db_mutate", { table, action, id: targetId }, "ok", `Updated ${table}/${targetId}`);
        saveStoreNow();
        await flushSupabase([table, "admin_assistant_audit"]);
        return { ok: true, data: { table, action, record: target } };
      }

      return { ok: false, error: `Unsupported action "${action}".` };
    }

    default:
      return null;
  }
}
