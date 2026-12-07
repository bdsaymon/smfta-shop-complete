const SHARD_PUBLIC_COLUMNS =
  "id,name,supabase_url,priority,max_rows,max_bytes,row_count,byte_count,usage_percent,is_active,is_full,is_primary,last_checked_at,notes,created_at,updated_at";

type AdminTableName =
  | "products" | "partners" | "profiles" | "orders" | "categories"
  | "db_shards" | "activity_log" | "admin_access" | "admin_assistant_audit"
  | "admin_login_attempts" | "admin_mode_attempts" | "admin_settings"
  | "ai_api_keys" | "ai_knowledge_docs" | "ai_permission_audit" | "ai_permissions"
  | "app_config" | "app_settings" | "chat_uploads" | "device_bans"
  | "notices" | "notifications" | "offer_types" | "offers"
  | "partner_api_logs" | "partner_wallet_transactions"
  | "partner_webhook_deliveries" | "payment_gateways"
  | "redeem_codes" | "referrals" | "shard_routing" | "sliders"
  | "social_links" | "super_admins" | "support_links" | "wallet_topups"
  | "user_roles";

import { generateImage, jsonSchema, tool } from "ai";
import { z } from "zod";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  getWriteTarget,
  listAllShards,
  getEntityShard,
  recordRouting,
  findEntityAcrossShards,
} from "@/lib/shard-router.server";
import { guardedTool, type PermCtx } from "@/lib/ai-permissions.server";
import { parsePaymentSms, normalizeTrx } from "@/lib/payment-sms";

function ok(data: unknown, msg = "OK") {
  return { success: true, message: msg, data };
}
function fail(err: unknown) {
  const anyErr = err as any;
  const message =
    err instanceof Error
      ? err.message
      : anyErr?.message
        ? [anyErr.message, anyErr.details, anyErr.hint].filter(Boolean).join(" — ")
        : typeof err === "string"
          ? err
          : JSON.stringify(err);
  return { success: false, message };
}

function normalizeSettingValue(value: unknown) {
  return typeof value === "object" && value !== null ? value : { value };
}

function scalarSettingValue(value: unknown) {
  if (typeof value === "object" && value !== null && "value" in (value as any))
    return (value as any).value;
  return value;
}

const SCHEMA_KEYS_TO_DROP = new Set([
  "$schema",
  "default",
  "pattern",
  "format",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "multipleOf",
  "propertyNames",
  "unevaluatedProperties",
]);

function sanitizeToolJsonSchema(value: any): any {
  if (Array.isArray(value)) return value.map(sanitizeToolJsonSchema);
  if (!value || typeof value !== "object") return value;
  const out: any = {};
  for (const [key, item] of Object.entries(value)) {
    if (SCHEMA_KEYS_TO_DROP.has(key)) continue;
    out[key] = sanitizeToolJsonSchema(item);
  }
  if (out.type === "object") {
    out.additionalProperties = false;
    out.properties = out.properties ?? {};
  }
  return out;
}

function providerCompatibleTool(def: any) {
  const schema = def?.inputSchema;
  if (!schema?.safeParseAsync) return def;
  return {
    ...def,
    inputSchema: jsonSchema(
      () =>
        sanitizeToolJsonSchema(
          z.toJSONSchema(schema, { target: "draft-7", io: "input", reused: "inline" }),
        ),
      {
        validate: async (value: unknown) => {
          const parsed = await schema.safeParseAsync(value);
          return parsed.success
            ? { success: true, value: parsed.data }
            : { success: false, error: parsed.error };
        },
      },
    ),
  };
}

const fallbackImageByKeyword: Array<{ match: RegExp; url: string }> = [
  {
    match: /youtube/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/e/ef/Youtube_logo.png",
  },
  // TikTok / Facebook / Telegram have no local brand art — use the shop's
  // own logo, never a third-party upload host.
  { match: /tiktok/i, url: "/logo.png" },
  { match: /facebook/i, url: "/logo.png" },
  { match: /telegram/i, url: "/logo.png" },
  {
    match: /instagram/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/a/a5/Instagram_icon.png",
  },
  {
    match: /netflix/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/0/08/Netflix_2015_logo.svg",
  },
  {
    match: /spotify/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/1/19/Spotify_logo_without_text.svg",
  },
  {
    match: /canva/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/0/08/Canva_icon_2021.svg",
  },
  {
    match: /google|play/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d0/Google_Play_Arrow_logo.svg/1200px-Google_Play_Arrow_logo.svg.png",
  },
  { match: /pubg/i, url: "https://www.pubgmobile.com/common/images/icon_logo.jpg" },
  {
    match: /free fire/i,
    url: "https://dl.dir.freefiremobile.com/common/web_event/hash/54f31449f5f91cf0cc223cc635cd5952jpg",
  },
  {
    match: /steam/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/8/83/Steam_icon_logo.svg",
  },
  {
    match: /itunes|apple/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/f/fa/Apple_logo_black.svg",
  },
  {
    match: /vpn|expressvpn/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/a/a2/ExpressVPN_logo.svg",
  },
  {
    match: /zoom/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/7/7b/Zoom_Communications_Logo.svg",
  },
  {
    match: /skype/i,
    url: "https://upload.wikimedia.org/wikipedia/commons/e/ec/Skype-icon-new.png",
  },
  {
    match: /mobile legends/i,
    url: "https://upload.wikimedia.org/wikipedia/en/9/9a/Mobile_Legends_Logo.png",
  },
];

function fallbackImageForProduct(name: string) {
  return fallbackImageByKeyword.find((item) => item.match.test(name))?.url ?? null;
}

async function uploadGeneratedImage(
  bucket: string,
  path: string,
  bytes: Uint8Array,
  mime = "image/png",
) {
  const { error: upErr } = await supabaseAdmin.storage
    .from(bucket)
    .upload(path, bytes, { contentType: mime, upsert: true });
  if (upErr) throw new Error(`upload: ${upErr.message}`);

  const { data: signed, error: signedErr } = await supabaseAdmin.storage
    .from(bucket)
    .createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
  if (signedErr || !signed?.signedUrl) throw new Error(`url: ${signedErr?.message ?? "failed"}`);
  return signed.signedUrl;
}

/**
 * Image generation now runs on the admin's own saved provider keys (see
 * src/lib/ai-chain.server.ts) instead of the removed hosted AI gateway.
 * Only Google + OpenAI keys are usable, because those are the image-capable
 * providers already installed as @ai-sdk/* packages in this project.
 */
const IMAGE_PROVIDER_MODELS = {
  google: "gemini-2.5-flash-image",
  openai: "gpt-image-1",
} as const;

type ImageProviderKind = keyof typeof IMAGE_PROVIDER_MODELS;

const IMAGE_MODEL_PREFERENCE: ImageProviderKind[] = ["google", "openai"];

const IMAGE_NOT_CONFIGURED =
  "AI image generation is not configured on this server. " +
  "Add a supported image provider key (Google Gemini or OpenAI) in /admin/ai-settings and try again. " +
  "— এই সার্ভারে AI ইমেজ জেনারেশন কনফিগার্ড নেই। /admin/ai-settings-এ Google অথবা OpenAI ইমেজ প্রোভাইডার key যোগ করে আবার চেষ্টা করুন।";

/** Returns every configured image-capable saved key, best provider first. */
async function findImageGenerators() {
  const { loadAiChain } = await import("@/lib/ai-chain.server");
  const chain = await loadAiChain();
  const usable = chain.filter(
    (c) => c.apiKey && (IMAGE_PROVIDER_MODELS as Record<string, string>)[c.provider],
  );
  usable.sort(
    (a, b) =>
      IMAGE_MODEL_PREFERENCE.indexOf(a.provider as ImageProviderKind) -
      IMAGE_MODEL_PREFERENCE.indexOf(b.provider as ImageProviderKind),
  );
  return usable;
}

function buildImageModel(kind: ImageProviderKind, apiKey: string) {
  const model = IMAGE_PROVIDER_MODELS[kind];
  return kind === "google"
    ? createGoogleGenerativeAI({ apiKey }).image(model)
    : createOpenAI({ apiKey }).image(model);
}

async function generateImageWithSavedProvider(prompt: string) {
  const generators = await findImageGenerators();
  if (!generators.length) throw new Error(IMAGE_NOT_CONFIGURED);
  let lastError: unknown = null;
  for (const candidate of generators) {
    try {
      const { image } = await generateImage({
        model: buildImageModel(candidate.provider as ImageProviderKind, candidate.apiKey),
        prompt,
        maxRetries: 1,
      });
      const bytes = image.uint8Array;
      if (!bytes?.length) throw new Error("provider returned no image bytes");
      return { bytes, mime: image.mediaType || "image/png" };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(IMAGE_NOT_CONFIGURED);
}

async function ensureCategoryOnShard(client: any, name: string): Promise<string | null> {
  const { data: cat } = await client
    .from("categories")
    .select("id")
    .ilike("name", name)
    .maybeSingle();
  if (cat) return cat.id;
  const slug =
    name
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^\w-]/g, "") || `cat-${Date.now()}`;
  const { data: created, error } = await client
    .from("categories")
    .insert({ name, slug })
    .select("id")
    .single();
  if (error) return null;
  return created.id;
}

/**
 * All tools. Every tool is wrapped with a permission guard via `TOOL_PERMS`
 * so it respects the AI Permission Scope. Super Admins bypass all checks.
 */
export function buildAdminTools(ctx: PermCtx) {
  const raw = {
    // ============ PRODUCTS ============
    list_products: tool({
      description: "সমস্ত shard থেকে product list করে (aggregate)। Optional category name filter।",
      inputSchema: z.object({ category: z.string().optional() }),
      execute: async ({ category }) => {
        try {
          const shards = await listAllShards();
          const rows: any[] = [];
          for (const s of shards) {
            const { data } = await s.client
              .from("products")
              .select("id,name,slug,price,stock,status,image,category_id,categories(name)")
              .order("created_at", { ascending: false })
              .limit(100);
            for (const r of data ?? []) rows.push({ ...r, _shard: s.name });
          }
          const filtered = category
            ? rows.filter((p: any) =>
                p.categories?.name?.toLowerCase().includes(category.toLowerCase()),
              )
            : rows;
          return ok(filtered);
        } catch (e) {
          return fail(e);
        }
      },
    }),

    create_product: tool({
      description:
        "নতুন product তৈরি — active write shard-এ যায়। category name দিলে ঐ shard-এ ঐ category তৈরি/reuse হবে।",
      inputSchema: z.object({
        name: z.string(),
        price: z.number(),
        stock: z.number().default(0),
        category: z.string().optional(),
        image_url: z.string().optional(),
        slug: z.string().optional(),
        status: z.enum(["active", "inactive"]).default("active"),
      }),
      execute: async ({ name, price, stock, category, image_url, slug, status }) => {
        try {
          const target = await getWriteTarget();
          const category_id = category
            ? await ensureCategoryOnShard(target.client, category)
            : null;
          const { data, error } = await target.client
            .from("products")
            .insert({
              name,
              price,
              stock,
              status,
              category_id,
              image: image_url || null,
              slug: slug || null,
            })
            .select()
            .single();
          if (error) return fail(error);
          await recordRouting("products", data.id, target.id);
          return ok(
            { ...data, _shard: target.name },
            `Product "${name}" তৈরি — shard: ${target.name}`,
          );
        } catch (e) {
          return fail(e);
        }
      },
    }),

    bulk_create_products: tool({
      description: "একাধিক product একসাথে তৈরি — সব active write shard-এ যায়।",
      inputSchema: z.object({
        products: z.array(
          z.object({
            name: z.string(),
            price: z.number(),
            stock: z.number().default(0),
            category: z.string().optional(),
            image_url: z.string().optional(),
            slug: z.string().optional(),
            status: z.enum(["active", "inactive"]).default("active"),
          }),
        ),
      }),
      execute: async ({ products }) => {
        const results: any[] = [];
        const target = await getWriteTarget();
        for (const p of products) {
          try {
            const category_id = p.category
              ? await ensureCategoryOnShard(target.client, p.category)
              : null;
            const { data, error } = await target.client
              .from("products")
              .insert({
                name: p.name,
                price: p.price,
                stock: p.stock,
                status: p.status,
                category_id,
                image: p.image_url || null,
                slug: p.slug || null,
              })
              .select()
              .single();
            if (error) results.push({ name: p.name, error: error.message });
            else {
              await recordRouting("products", data.id, target.id);
              results.push({ id: data.id, name: data.name });
            }
          } catch (e: any) {
            results.push({ name: p.name, error: e?.message });
          }
        }
        return ok(results, `${results.length}টি product — shard: ${target.name}`);
      },
    }),

    update_product: tool({
      description:
        "Product update by id or name. IMPORTANT: customer-facing prices live in `packages` (duration/variant list). To change what customers pay, set `packages` (full list of {label, price}) or `variant_prices` (per-label) or `scale_prices_percent`. The top-level `price` is only a legacy fallback for products with no packages.",
      inputSchema: z.object({
        id: z.string().optional(),
        name_match: z.string().optional(),
        set: z.object({
          name: z.string().optional(),
          price: z.number().optional(),
          stock: z.number().optional(),
          status: z.enum(["active", "inactive"]).optional(),
          image: z.string().optional(),
          image_url: z.string().optional(),
          slug: z.string().optional(),
          packages: z
            .array(z.object({ label: z.string(), price: z.number() }))
            .optional()
            .describe("Replace the full duration/variant price list."),
          variant_prices: z
            .array(z.object({ label: z.string(), price: z.number() }))
            .optional()
            .describe("Update only these variant labels, keep the rest."),
          scale_prices_percent: z
            .number()
            .optional()
            .describe("Scale every existing variant price by this percent (e.g. 20 = +20%)."),
        }),
      }),
      execute: async ({ id, name_match, set }) => {
        try {
          let target: { shard: any; row: any } | null = null;
          if (id) {
            const shard = await getEntityShard("products", id);
            const { data } = await shard.client
              .from("products")
              .select("*")
              .eq("id", id)
              .maybeSingle();
            if (data) target = { shard, row: data };
          } else if (name_match) {
            target = await findEntityAcrossShards("products", { nameLike: name_match });
          }
          if (!target) return fail("Product পাওয়া যায়নি");
          const patch: any = { ...set };
          if (patch.image_url) {
            patch.image = patch.image_url;
            delete patch.image_url;
          }
          const { normalizeVariantPrices, nameKey } = await import(
            "@/lib/reference-catalog.server"
          );
          const existing = Array.isArray(target.row.packages)
            ? target.row.packages.map((p: any) => ({
                ...p,
                label: String(p?.label ?? ""),
                price: Number(p?.price ?? 0),
              }))
            : [];
          const variantPatch = patch.variant_prices;
          const scale = patch.scale_prices_percent;
          delete patch.variant_prices;
          delete patch.scale_prices_percent;

          if (Array.isArray(patch.packages) && patch.packages.length) {
            patch.packages = normalizeVariantPrices(
              patch.packages.map((p: any) => ({ label: String(p.label), price: Number(p.price) })),
            );
          } else if (Array.isArray(variantPatch) && variantPatch.length) {
            const base = existing.length ? existing : variantPatch;
            patch.packages = normalizeVariantPrices(
              base.map((p: any) => {
                const hit = variantPatch.find(
                  (v: any) => nameKey(v.label) === nameKey(p.label),
                );
                return { ...p, price: hit ? Number(hit.price) : Number(p.price) };
              }),
            );
          } else if (Number.isFinite(scale) && existing.length) {
            patch.packages = normalizeVariantPrices(
              existing.map((p: any) => ({
                ...p,
                price: Math.round(Number(p.price) * (1 + Number(scale) / 100)),
              })),
            );
          } else if (Number.isFinite(patch.price) && existing.length === 1) {
            // Single-variant product: keep the visible variant in sync.
            patch.packages = [{ ...existing[0], price: Number(patch.price) }];
          }

          // Refuse BEFORE writing: a single top-level price cannot express
          // multiple duration prices, and writing it would look like success.
          if (Number.isFinite(patch.price) && existing.length > 1 && !patch.packages) {
            return {
              success: false,
              message:
                `"${target.row.name}" has ${existing.length} duration options — the top-level price is NOT what customers pay, so nothing was changed. ` +
                `Call update_product again with packages / variant_prices / scale_prices_percent. Current variants: ` +
                existing.map((p: any) => `${p.label}: ৳${p.price}`).join(", "),
              data: { id: target.row.id, name: target.row.name, packages: existing },
            };
          }
          if (Array.isArray(patch.packages) && patch.packages.length) {
            // Keep the legacy column aligned with the top variant.
            patch.price = patch.packages[patch.packages.length - 1].price;
          }
          const { data, error } = await target.shard.client
            .from("products")
            .update(patch)
            .eq("id", target.row.id)
            .select()
            .single();
          if (error) return fail(error);
          const livePackages = Array.isArray(data?.packages) ? data.packages : [];
          const priceNote = livePackages.length
            ? ` — live variant prices: ${livePackages
                .map((p: any) => `${p.label || "default"}: ৳${p.price}`)
                .join(", ")}`
            : "";
          return ok(
            { ...data, _shard: target.shard.name },
            `Updated — shard: ${target.shard.name}${priceNote}`,
          );
        } catch (e) {
          return fail(e);
        }
      },
    }),

    analyze_url: tool({
      description:
        "Read ANY public website link the admin pastes (read-only, no changes): returns the page title, description, cleaned text content, every price found on it, and its main links. Use this whenever the admin shares a URL and asks what is on it, to compare prices, to copy a product structure, or to base a content change on it. After reading, apply changes with the normal tools (update_product, create_product, update_setting, match_prices_from_reference_site, ...) — and for bulk/destructive changes still summarise first and wait for the admin's confirmation.",
      inputSchema: z.object({
        url: z.string().describe("Any public http/https link the admin pasted."),
        follow_links: z
          .array(z.string())
          .optional()
          .describe("Optional extra pages (absolute or site-relative) to read as well, max 4."),
        max_chars: z.number().optional().describe("Text budget per page, default 6000."),
      }),
      execute: async ({ url, follow_links, max_chars }) => {
        try {
          const { analyzeUrl, normalizeUrl } = await import("@/lib/web-read.server");
          const main = await analyzeUrl(url, max_chars ?? 6000);
          const extras: unknown[] = [];
          for (const raw of (follow_links ?? []).slice(0, 4)) {
            try {
              const abs = /^https?:\/\//i.test(raw)
                ? raw
                : new URL(raw, normalizeUrl(url).origin).toString();
              extras.push(await analyzeUrl(abs, Math.min(max_chars ?? 6000, 4000)));
            } catch (e: any) {
              extras.push({ url: raw, error: e?.message || String(e) });
            }
          }
          return ok(
            { page: main, extra_pages: extras },
            `Read ${main.host} — ${main.prices.length} price(s) found`,
          );
        } catch (e) {
          return fail(e);
        }
      },
    }),

    match_prices_from_reference_site: tool({
      // read-only web analysis lives just above so the model always sees it first
      description:
        "Sync catalog from ANY reference/competitor storefront URL the admin gives you (not just one specific site): (a) mirror its prices onto EXISTING products here (all duration variants), and (b) when create_missing is true, CREATE products that exist there but not here, in the closest existing category (creating the category only if clearly needed). Never copies design/layout/theme — offers and prices only. Use dry_run=true first to show a before/after summary (price changes + products/categories to be created).",
      inputSchema: z.object({
        reference_url: z.string().describe("Any storefront link the admin pasted, e.g. https://example.com"),
        dry_run: z
          .boolean()
          .optional()
          .describe("true = only report the planned changes (default true)."),
        only_products: z
          .array(z.string())
          .optional()
          .describe("Limit to these of our product names."),
        min_score: z.number().optional().describe("Name-match threshold 0-1, default 0.5."),
        create_missing: z
          .boolean()
          .optional()
          .describe(
            "true (default) = also create products found on the reference site that we do not have yet.",
          ),
        create_categories: z
          .boolean()
          .optional()
          .describe(
            "true (default) = create a category when a whole reference category has no close match here.",
          ),
      }),
      execute: async ({
        reference_url,
        dry_run,
        only_products,
        min_score,
        create_missing,
        create_categories,
      }) => {
        try {
          const {
            fetchReferenceCatalog,
            bestMatch,
            mapVariantPrices,
            normalizeVariantPrices,
            nameScore,
            slugifyName,
            mapToCategoryKey,
            buildNewProductRow,
          } = await import("@/lib/reference-catalog.server");
          const apply = dry_run === false;
          const wantCreate = create_missing !== false;
          const { products: refs, errors: refErrors } = await fetchReferenceCatalog(reference_url);
          if (!refs.length)
            return fail(
              `Could not read any priced product from ${reference_url} (${refErrors.length} page errors)`,
            );

          const shards = await listAllShards();
          const updated: any[] = [];
          const unmatched: string[] = [];
          const failed: any[] = [];
          const matchedRefIds = new Set<string>();
          const ownNames: string[] = [];

          for (const shard of shards) {
            const { data: own } = await shard.client
              .from("products")
              .select("id,name,price,packages,status");
            for (const row of own ?? []) {
              ownNames.push(String(row.name));
              if (
                only_products?.length &&
                !only_products.some((n) =>
                  String(row.name).toLowerCase().includes(String(n).toLowerCase()),
                )
              )
                continue;
              const match = bestMatch(row.name, refs, min_score ?? 0.5);
              if (!match) {
                unmatched.push(row.name);
                continue;
              }
              matchedRefIds.add(match.ref.id);
              const ownVariants = Array.isArray(row.packages)
                ? row.packages.map((p: any) => ({
                    ...p,
                    label: String(p?.label ?? ""),
                    price: Number(p?.price ?? 0),
                  }))
                : [{ label: "", price: Number(row.price ?? 0) }];
              const plan = mapVariantPrices(ownVariants, match.ref.variants);
              const nextPackages = normalizeVariantPrices(
                ownVariants.map((v, i) => ({ ...v, price: plan[i].next })),
              );
              const entry = {
                id: row.id,
                product: row.name,
                reference: match.ref.name,
                reference_url: match.ref.url,
                match_score: Math.round(match.score * 100) / 100,
                changes: plan.map((p, i) => ({
                  label: p.label || "default",
                  before: p.old,
                  after: nextPackages[i].price,
                  reference_variant: p.from,
                })),
                applied: false,
                verified: null as boolean | null,
              };
              if (apply) {
                const { data: saved, error } = await shard.client
                  .from("products")
                  .update({
                    packages: nextPackages,
                    price: nextPackages[nextPackages.length - 1].price,
                  })
                  .eq("id", row.id)
                  .select("id,name,price,packages")
                  .single();
                if (error) {
                  failed.push({ product: row.name, error: error.message });
                  continue;
                }
                // Verify against a fresh read of what customers will see.
                const { data: live } = await shard.client
                  .from("products")
                  .select("packages")
                  .eq("id", row.id)
                  .maybeSingle();
                const livePkgs = Array.isArray(live?.packages) ? live.packages : [];
                entry.applied = true;
                entry.verified = nextPackages.every((want, i) =>
                  Number(livePkgs[i]?.price) === Number(want.price),
                );
                (entry as any).live_prices = livePkgs.map(
                  (p: any) => `${p.label || "default"}: ৳${p.price}`,
                );
                void saved;
              }
              updated.push(entry);
            }
          }

          /* ---- (b) create products the reference site has but we do not ---- */
          const created: any[] = [];
          const createdCategories: any[] = [];
          if (wantCreate) {
            const target = shards[0];
            const { data: cats } = await target.client.from("categories").select("id,name,slug");
            const categories = [...((cats ?? []) as any[])];
            const { data: allOwn } = await target.client.from("products").select("slug");
            const takenSlugs = new Set(
              (allOwn ?? []).map((p: any) => String(p.slug ?? "")).filter(Boolean),
            );
            const missing = refs.filter(
              (ref) =>
                !matchedRefIds.has(ref.id) &&
                (!only_products?.length ||
                  only_products.some((n) =>
                    ref.name.toLowerCase().includes(String(n).toLowerCase()),
                  )) &&
                !ownNames.some((own) => nameScore(own, ref.name) >= (min_score ?? 0.5)),
            );

            for (const ref of missing) {
              // Closest existing category, else create it when clearly needed.
              let cat = categories
                .map((c) => ({ c, s: nameScore(ref.category ?? ref.name, c.name) }))
                .sort((a, b) => b.s - a.s)[0];
              let categoryId: string | null = cat && cat.s >= 0.4 ? cat.c.id : null;
              const prettyCategory = (ref.category ?? "")
                .toLowerCase()
                .split(/[\s-]+/)
                .filter(Boolean)
                .map((w) => w[0].toUpperCase() + w.slice(1))
                .join(" ");
              if (!categoryId && create_categories !== false && prettyCategory) {
                const slug = slugifyName(prettyCategory);
                if (apply) {
                  const { data: newCat, error } = await target.client
                    .from("categories")
                    .insert({ name: prettyCategory, slug, status: "active" })
                    .select("id,name,slug")
                    .single();
                  if (error) {
                    failed.push({ category: prettyCategory, error: error.message });
                  } else {
                    categories.push(newCat as any);
                    categoryId = (newCat as any).id;
                    createdCategories.push({ name: prettyCategory, slug, applied: true });
                  }
                } else {
                  categories.push({ id: `pending:${slug}`, name: prettyCategory, slug } as any);
                  categoryId = `pending:${slug}`;
                  createdCategories.push({ name: prettyCategory, slug, applied: false });
                }
              }
              const categoryKey = mapToCategoryKey(ref.category, ref.name);
              let slug = slugifyName(ref.name);
              let n = 2;
              while (takenSlugs.has(slug)) slug = `${slugifyName(ref.name)}-${n++}`;
              takenSlugs.add(slug);
              const row = buildNewProductRow(ref, {
                categoryId: categoryId && !categoryId.startsWith("pending:") ? categoryId : null,
                categoryKey,
                slug,
              });
              const entry: any = {
                product: ref.name,
                reference_url: ref.url,
                category: categories.find((c) => c.id === categoryId)?.name ?? categoryKey,
                variants: row.packages.map((p: any) => `${p.label}: ৳${p.price}`),
                created: false,
                verified: null as boolean | null,
              };
              if (apply) {
                const { data: saved, error } = await target.client
                  .from("products")
                  .insert(row)
                  .select("id,name,slug,packages")
                  .single();
                if (error) {
                  failed.push({ product: ref.name, error: error.message });
                  continue;
                }
                const { data: live } = await target.client
                  .from("products")
                  .select("packages")
                  .eq("id", (saved as any).id)
                  .maybeSingle();
                const livePkgs = Array.isArray(live?.packages) ? live.packages : [];
                entry.id = (saved as any).id;
                entry.created = true;
                entry.verified =
                  livePkgs.length === row.packages.length &&
                  row.packages.every(
                    (want: any, i: number) => Number(livePkgs[i]?.price) === Number(want.price),
                  );
                entry.live_prices = livePkgs.map((p: any) => `${p.label}: ৳${p.price}`);
              }
              created.push(entry);
            }
          }

          const verifiedCount = updated.filter((u) => u.verified).length;
          const createdVerified = created.filter((c) => c.verified).length;
          return ok(
            {
              mode: apply ? "applied" : "dry_run",
              reference_products_read: refs.length,
              reference_page_errors: refErrors,
              matched: updated,
              created_products: created,
              created_categories: createdCategories,
              unmatched_left_untouched: unmatched,
              failed,
            },
            apply
              ? `${verifiedCount}/${updated.length} existing products re-priced (verified live) and ${createdVerified}/${created.length} new products created from ${reference_url}` +
                `${createdCategories.length ? `, ${createdCategories.length} new categor${createdCategories.length === 1 ? "y" : "ies"}` : ""}. ` +
                `${unmatched.length} of our products had no match and were left untouched.`
              : `Plan only (nothing changed yet): ${updated.length} existing products would be re-priced, ` +
                `${created.length} NEW products would be created${createdCategories.length ? ` in ${createdCategories.length} new categor${createdCategories.length === 1 ? "y" : "ies"}` : ""}, ` +
                `${unmatched.length} of our products have no match and stay untouched. Show this before/after summary and ask the admin to confirm.`,
          );
        } catch (e) {
          return fail(e);
        }
      },
    }),

    delete_product: tool({
      description: "Product delete — id বা name দিয়ে সঠিক shard-এ।",
      inputSchema: z.object({ id: z.string().optional(), name_match: z.string().optional() }),
      execute: async ({ id, name_match }) => {
        try {
          let target: { shard: any; row: any } | null = null;
          if (id) {
            const shard = await getEntityShard("products", id);
            const { data } = await shard.client
              .from("products")
              .select("id,name")
              .eq("id", id)
              .maybeSingle();
            if (data) target = { shard, row: data };
          } else if (name_match) {
            target = await findEntityAcrossShards("products", { nameLike: name_match });
          }
          if (!target) return fail("Product পাওয়া যায়নি");
          const { error } = await target.shard.client
            .from("products")
            .delete()
            .eq("id", target.row.id);
          if (error) return fail(error);
          await supabaseAdmin
            .from("shard_routing")
            .delete()
            .eq("entity", "products")
            .eq("entity_id", target.row.id);
          return ok({ id: target.row.id }, `Delete সম্পন্ন — shard: ${target.shard.name}`);
        } catch (e) {
          return fail(e);
        }
      },
    }),

    // ============ CATEGORIES ============
    list_categories: tool({
      description: "সমস্ত shard থেকে category list।",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const shards = await listAllShards();
          const rows: any[] = [];
          for (const s of shards) {
            const { data } = await s.client.from("categories").select("*").order("name");
            for (const r of data ?? []) rows.push({ ...r, _shard: s.name });
          }
          return ok(rows);
        } catch (e) {
          return fail(e);
        }
      },
    }),
    create_category: tool({
      description: "নতুন category তৈরি — active write shard-এ।",
      inputSchema: z.object({
        name: z.string(),
        slug: z.string().optional(),
        status: z.enum(["active", "inactive"]).default("active"),
      }),
      execute: async ({ name, slug, status }) => {
        try {
          const target = await getWriteTarget();
          const s =
            slug ||
            name
              .toLowerCase()
              .replace(/\s+/g, "-")
              .replace(/[^\w-]/g, "") ||
            `cat-${Date.now()}`;
          const { data, error } = await target.client
            .from("categories")
            .insert({ name, slug: s, status })
            .select()
            .single();
          if (error) return fail(error);
          await recordRouting("categories", data.id, target.id);
          return ok({ ...data, _shard: target.name }, `Category "${name}" — shard: ${target.name}`);
        } catch (e) {
          return fail(e);
        }
      },
    }),
    update_category: tool({
      description: "Category update — সঠিক shard-এ।",
      inputSchema: z.object({
        id: z.string().optional(),
        name_match: z.string().optional(),
        set: z.object({
          name: z.string().optional(),
          slug: z.string().optional(),
          status: z.enum(["active", "inactive"]).optional(),
        }),
      }),
      execute: async ({ id, name_match, set }) => {
        try {
          let target: { shard: any; row: any } | null = null;
          if (id) {
            const shard = await getEntityShard("categories", id);
            const { data } = await shard.client
              .from("categories")
              .select("*")
              .eq("id", id)
              .maybeSingle();
            if (data) target = { shard, row: data };
          } else if (name_match) {
            target = await findEntityAcrossShards("categories", { nameLike: name_match });
          }
          if (!target) return fail("Category পাওয়া যায়নি");
          const { data, error } = await target.shard.client
            .from("categories")
            .update(set)
            .eq("id", target.row.id)
            .select()
            .single();
          if (error) return fail(error);
          return ok({ ...data, _shard: target.shard.name }, "Category update");
        } catch (e) {
          return fail(e);
        }
      },
    }),
    delete_category: tool({
      description: "Category delete।",
      inputSchema: z.object({ id: z.string().optional(), name_match: z.string().optional() }),
      execute: async ({ id, name_match }) => {
        try {
          let target: { shard: any; row: any } | null = null;
          if (id) {
            const shard = await getEntityShard("categories", id);
            const { data } = await shard.client
              .from("categories")
              .select("id,name")
              .eq("id", id)
              .maybeSingle();
            if (data) target = { shard, row: data };
          } else if (name_match) {
            target = await findEntityAcrossShards("categories", { nameLike: name_match });
          }
          if (!target) return fail("Category পাওয়া যায়নি");
          const { error } = await target.shard.client
            .from("categories")
            .delete()
            .eq("id", target.row.id);
          if (error) return fail(error);
          await supabaseAdmin
            .from("shard_routing")
            .delete()
            .eq("entity", "categories")
            .eq("entity_id", target.row.id);
          return ok({ id: target.row.id }, "Category delete");
        } catch (e) {
          return fail(e);
        }
      },
    }),

    // ============ OFFERS ============
    list_offers: tool({
      description: "সমস্ত shard থেকে offer list।",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const shards = await listAllShards();
          const rows: any[] = [];
          for (const s of shards) {
            const { data } = await s.client
              .from("offers")
              .select("*")
              .order("created_at", { ascending: false });
            for (const r of data ?? []) rows.push({ ...r, _shard: s.name });
          }
          return ok(rows);
        } catch (e) {
          return fail(e);
        }
      },
    }),
    create_offer: tool({
      description: "নতুন offer তৈরি — active write shard-এ।",
      inputSchema: z.object({
        title: z.string(),
        type: z.enum(["percent", "flat", "cashback"]).default("percent"),
        discount: z.string(),
        expires: z.string().optional(),
        product_name: z.string().optional(),
        status: z.enum(["active", "inactive"]).default("active"),
      }),
      execute: async ({ title, type, discount, expires, product_name, status }) => {
        try {
          const target = await getWriteTarget();
          let product_id: string | null = null;
          if (product_name) {
            const { data } = await target.client
              .from("products")
              .select("id")
              .ilike("name", `%${product_name}%`)
              .limit(1)
              .maybeSingle();
            product_id = data?.id ?? null;
          }
          const { data, error } = await target.client
            .from("offers")
            .insert({ title, type, discount, expires, status, product_id })
            .select()
            .single();
          if (error) return fail(error);
          await recordRouting("offers", data.id, target.id);
          return ok({ ...data, _shard: target.name }, `Offer "${title}" — shard: ${target.name}`);
        } catch (e) {
          return fail(e);
        }
      },
    }),
    update_offer: tool({
      description: "Offer update।",
      inputSchema: z.object({
        id: z.string().optional(),
        title_match: z.string().optional(),
        set: z.object({
          title: z.string().optional(),
          type: z.enum(["percent", "flat", "cashback"]).optional(),
          discount: z.string().optional(),
          expires: z.string().optional(),
          status: z.enum(["active", "inactive"]).optional(),
        }),
      }),
      execute: async ({ id, title_match, set }) => {
        try {
          let target: { shard: any; row: any } | null = null;
          if (id) {
            const shard = await getEntityShard("offers", id);
            const { data } = await shard.client
              .from("offers")
              .select("*")
              .eq("id", id)
              .maybeSingle();
            if (data) target = { shard, row: data };
          } else if (title_match) {
            target = await findEntityAcrossShards("offers", {
              nameLike: title_match,
              column: "title",
            });
          }
          if (!target) return fail("Offer পাওয়া যায়নি");
          const { data, error } = await target.shard.client
            .from("offers")
            .update(set)
            .eq("id", target.row.id)
            .select()
            .single();
          if (error) return fail(error);
          return ok({ ...data, _shard: target.shard.name }, "Offer update");
        } catch (e) {
          return fail(e);
        }
      },
    }),
    delete_offer: tool({
      description: "Offer delete।",
      inputSchema: z.object({ id: z.string().optional(), title_match: z.string().optional() }),
      execute: async ({ id, title_match }) => {
        try {
          let target: { shard: any; row: any } | null = null;
          if (id) {
            const shard = await getEntityShard("offers", id);
            const { data } = await shard.client
              .from("offers")
              .select("id,title")
              .eq("id", id)
              .maybeSingle();
            if (data) target = { shard, row: data };
          } else if (title_match) {
            target = await findEntityAcrossShards("offers", {
              nameLike: title_match,
              column: "title",
            });
          }
          if (!target) return fail("Offer পাওয়া যায়নি");
          const { error } = await target.shard.client
            .from("offers")
            .delete()
            .eq("id", target.row.id);
          if (error) return fail(error);
          await supabaseAdmin
            .from("shard_routing")
            .delete()
            .eq("entity", "offers")
            .eq("entity_id", target.row.id);
          return ok({ id: target.row.id }, "Offer delete");
        } catch (e) {
          return fail(e);
        }
      },
    }),

    // ============ SLIDERS ============
    list_sliders: tool({
      description: "সমস্ত slider list।",
      inputSchema: z.object({}),
      execute: async () => {
        const { data, error } = await supabaseAdmin.from("sliders").select("*").order("sort_order");
        return error ? fail(error) : ok(data);
      },
    }),
    create_slider: tool({
      description: "নতুন slider তৈরি।",
      inputSchema: z.object({
        title: z.string(),
        image_url: z.string().optional(),
        link: z.string().default("#"),
        sort_order: z.number().int().default(0),
        status: z.enum(["active", "inactive"]).default("active"),
      }),
      execute: async (v) => {
        const { data, error } = await supabaseAdmin.from("sliders").insert(v).select().single();
        return error ? fail(error) : ok(data, `Slider "${v.title}" তৈরি`);
      },
    }),
    create_default_sliders: tool({
      description:
        "দ্রুত ৩টি clean homepage banner/slider তৈরি করে, যাতে user-side banner carousel DB থেকে live দেখায়।",
      inputSchema: z.object({ clear_existing: z.boolean().default(false) }),
      execute: async ({ clear_existing }) => {
        try {
          if (clear_existing)
            await supabaseAdmin
              .from("sliders")
              .delete()
              .neq("id", "00000000-0000-0000-0000-000000000000");
          const rows = [
            // Own asset only — replace with a real banner via
            // generate_slider_image or /admin/sliders.
            {
              title: "Social Media Boost",
              image_url: "/logo.png",
              link: "#social",
              sort_order: 1,
              status: "active",
            },
            {
              title: "Gaming Essentials",
              image_url: "/logo.png",
              link: "#accessories",
              sort_order: 2,
              status: "active",
            },
            {
              title: "Digital Subscriptions",
              image_url: "/logo.png",
              link: "#subscription",
              sort_order: 3,
              status: "active",
            },
          ];
          const { data, error } = await supabaseAdmin.from("sliders").insert(rows).select();
          return error ? fail(error) : ok(data, `${data?.length ?? 0}টি live banner তৈরি হয়েছে`);
        } catch (e) {
          return fail(e);
        }
      },
    }),
    generate_slider_image: tool({
      description:
        "AI দিয়ে নতুন homepage banner image তৈরি করে product-images storage-এ upload করে sliders table-এ live slider বানায়।",
      inputSchema: z.object({
        title: z.string(),
        prompt: z.string().optional(),
        link: z.string().default("#"),
        sort_order: z.number().int().default(0),
      }),
      execute: async ({ title, prompt, link, sort_order }) => {
        try {
          const promptText =
            prompt ||
            `Premium ecommerce website banner for MSFTA SHOP: ${title}. Sharp, modern, clean product-focused digital services artwork, no readable text, high contrast, wide hero banner.`;
          const { bytes, mime } = await generateImageWithSavedProvider(promptText);
          const path = `sliders/${Date.now()}-${
            title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, "") || "banner"
          }.png`;
          const image_url = await uploadGeneratedImage("product-images", path, bytes, mime);
          const { data, error } = await supabaseAdmin
            .from("sliders")
            .insert({ title, image_url, link, sort_order, status: "active" })
            .select()
            .single();
          return error ? fail(error) : ok(data, "AI banner generate + live slider তৈরি হয়েছে");
        } catch (e) {
          return fail(e);
        }
      },
    }),
    update_slider: tool({
      description: "Slider update — id বা title দিয়ে।",
      inputSchema: z.object({
        id: z.string().optional(),
        title_match: z.string().optional(),
        set: z.object({
          title: z.string().optional(),
          image_url: z.string().optional(),
          link: z.string().optional(),
          sort_order: z.number().int().optional(),
          status: z.enum(["active", "inactive"]).optional(),
        }),
      }),
      execute: async ({ id, title_match, set }) => {
        let target = id;
        if (!target && title_match) {
          const { data } = await supabaseAdmin
            .from("sliders")
            .select("id")
            .ilike("title", `%${title_match}%`)
            .limit(1)
            .maybeSingle();
          target = data?.id;
        }
        if (!target) return fail("Slider পাওয়া যায়নি");
        const { data, error } = await supabaseAdmin
          .from("sliders")
          .update(set)
          .eq("id", target)
          .select()
          .single();
        return error ? fail(error) : ok(data, "Slider update");
      },
    }),
    delete_slider: tool({
      description: "Slider delete।",
      inputSchema: z.object({ id: z.string().optional(), title_match: z.string().optional() }),
      execute: async ({ id, title_match }) => {
        let target = id;
        if (!target && title_match) {
          const { data } = await supabaseAdmin
            .from("sliders")
            .select("id")
            .ilike("title", `%${title_match}%`)
            .limit(1)
            .maybeSingle();
          target = data?.id;
        }
        if (!target) return fail("Slider পাওয়া যায়নি");
        const { error } = await supabaseAdmin.from("sliders").delete().eq("id", target);
        return error ? fail(error) : ok({ id: target }, "Slider deleted");
      },
    }),

    // ============ NOTICES ============
    list_notices: tool({
      description: "সমস্ত notice list।",
      inputSchema: z.object({}),
      execute: async () => {
        const { data, error } = await supabaseAdmin
          .from("notices")
          .select("*")
          .order("created_at", { ascending: false });
        return error ? fail(error) : ok(data);
      },
    }),
    create_notice: tool({
      description: "নতুন notice তৈরি।",
      inputSchema: z.object({
        title: z.string(),
        body: z.string().optional(),
        priority: z.enum(["high", "medium", "low"]).default("medium"),
        status: z.enum(["active", "inactive"]).default("active"),
      }),
      execute: async (v) => {
        const { data, error } = await supabaseAdmin.from("notices").insert(v).select().single();
        return error ? fail(error) : ok(data, `Notice "${v.title}" তৈরি`);
      },
    }),
    update_notice: tool({
      description: "Notice update।",
      inputSchema: z.object({
        id: z.string().optional(),
        title_match: z.string().optional(),
        set: z.object({
          title: z.string().optional(),
          body: z.string().optional(),
          priority: z.enum(["high", "medium", "low"]).optional(),
          status: z.enum(["active", "inactive"]).optional(),
        }),
      }),
      execute: async ({ id, title_match, set }) => {
        let target = id;
        if (!target && title_match) {
          const { data } = await supabaseAdmin
            .from("notices")
            .select("id")
            .ilike("title", `%${title_match}%`)
            .limit(1)
            .maybeSingle();
          target = data?.id;
        }
        if (!target) return fail("Notice পাওয়া যায়নি");
        const { data, error } = await supabaseAdmin
          .from("notices")
          .update(set)
          .eq("id", target)
          .select()
          .single();
        return error ? fail(error) : ok(data, "Notice update");
      },
    }),
    delete_notice: tool({
      description: "Notice delete।",
      inputSchema: z.object({ id: z.string().optional(), title_match: z.string().optional() }),
      execute: async ({ id, title_match }) => {
        let target = id;
        if (!target && title_match) {
          const { data } = await supabaseAdmin
            .from("notices")
            .select("id")
            .ilike("title", `%${title_match}%`)
            .limit(1)
            .maybeSingle();
          target = data?.id;
        }
        if (!target) return fail("Notice পাওয়া যায়নি");
        const { error } = await supabaseAdmin.from("notices").delete().eq("id", target);
        return error ? fail(error) : ok({ id: target }, "Notice deleted");
      },
    }),

    // ============ ORDERS ============
    list_orders: tool({
      description: "সমস্ত order list (recent 200)।",
      inputSchema: z.object({
        status: z.enum(["pending", "processing", "complete", "cancelled"]).optional(),
      }),
      execute: async ({ status }) => {
        let q = supabaseAdmin
          .from("orders")
          .select("id,user_id,product_name,package_label,price,payment_method,status,created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        if (status) q = q.eq("status", status);
        const { data, error } = await q;
        return error ? fail(error) : ok(data);
      },
    }),
    update_order_status: tool({
      description: "Order status পরিবর্তন — pending/processing/complete/cancelled।",
      inputSchema: z.object({
        id: z.string(),
        status: z.enum(["pending", "processing", "complete", "cancelled"]),
      }),
      execute: async ({ id, status }) => {
        const { data, error } = await supabaseAdmin
          .from("orders")
          .update({ status })
          .eq("id", id)
          .select()
          .single();
        return error ? fail(error) : ok(data, `Order → ${status}`);
      },
    }),
    delete_order: tool({
      description: "Order delete।",
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => {
        const { error } = await supabaseAdmin.from("orders").delete().eq("id", id);
        return error ? fail(error) : ok({ id }, "Order deleted");
      },
    }),

    // ============ USER BAN / BALANCE ============
    ban_user: tool({
      description: "User ban/unban — email বা id দিয়ে।",
      inputSchema: z.object({
        email: z.string().optional(),
        user_id: z.string().optional(),
        banned: z.boolean().default(true),
      }),
      execute: async ({ email, user_id, banned }) => {
        let uid = user_id;
        if (!uid && email) {
          const { data } = await supabaseAdmin
            .from("profiles")
            .select("id")
            .eq("email", email)
            .maybeSingle();
          uid = data?.id;
        }
        if (!uid) return fail("User পাওয়া যায়নি");
        const { error } = await supabaseAdmin.from("profiles").update({ banned }).eq("id", uid);
        return error
          ? fail(error)
          : ok({ user_id: uid, banned }, banned ? "User banned" : "User unbanned");
      },
    }),
    set_user_balance: tool({
      description: "User এর wallet balance সেট করে।",
      inputSchema: z.object({
        email: z.string().optional(),
        user_id: z.string().optional(),
        balance: z.number(),
      }),
      execute: async ({ email, user_id, balance }) => {
        let uid = user_id;
        if (!uid && email) {
          const { data } = await supabaseAdmin
            .from("profiles")
            .select("id")
            .eq("email", email)
            .maybeSingle();
          uid = data?.id;
        }
        if (!uid) return fail("User পাওয়া যায়নি");
        const { error } = await supabaseAdmin.from("profiles").update({ balance }).eq("id", uid);
        return error ? fail(error) : ok({ user_id: uid, balance }, `Balance = ৳${balance}`);
      },
    }),
    adjust_user_balance: tool({
      description: "User এর balance-এ delta যোগ/বিয়োগ (top-up বা refund)।",
      inputSchema: z.object({
        email: z.string().optional(),
        user_id: z.string().optional(),
        delta: z.number(),
      }),
      execute: async ({ email, user_id, delta }) => {
        let uid = user_id;
        if (!uid && email) {
          const { data } = await supabaseAdmin
            .from("profiles")
            .select("id")
            .eq("email", email)
            .maybeSingle();
          uid = data?.id;
        }
        if (!uid) return fail("User পাওয়া যায়নি");
        const { data: prof } = await supabaseAdmin
          .from("profiles")
          .select("balance")
          .eq("id", uid)
          .maybeSingle();
        const nb = Number(prof?.balance ?? 0) + delta;
        const { error } = await supabaseAdmin
          .from("profiles")
          .update({ balance: nb })
          .eq("id", uid);
        return error
          ? fail(error)
          : ok({ user_id: uid, balance: nb, delta }, `Δ ${delta} → ৳${nb}`);
      },
    }),

    // ============ WALLET TOP-UP VERIFICATION (bKash / Nagad SMS) ============
    list_pending_topups: tool({
      description:
        "Pending wallet top-up requests (bKash/Nagad) — customer, amount, method, TrxID, submitted time.",
      inputSchema: z.object({ limit: z.number().default(20) }),
      execute: async ({ limit }) => {
        const { data, error } = await supabaseAdmin
          .from("wallet_topups")
          .select("id,user_id,amount,method,sender,trx_id,status,created_at")
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(Math.min(Number(limit) || 20, 50));
        if (error) return fail(error);
        const rows = Array.isArray(data) ? data : [];
        const ids = [...new Set(rows.map((r: any) => r.user_id))];
        const { data: profiles } = ids.length
          ? await supabaseAdmin.from("profiles").select("id,name,email").in("id", ids)
          : { data: [] as any[] };
        const byId = new Map((profiles ?? []).map((p: any) => [p.id, p]));
        return ok(
          rows.map((r: any) => ({
            ...r,
            customer: byId.get(r.user_id)?.email ?? byId.get(r.user_id)?.name ?? r.user_id,
          })),
          `${rows.length} pending top-up(s)`,
        );
      },
    }),
    verify_payment_sms: tool({
      description:
        "Match a raw bKash/Nagad confirmation SMS (pasted by the admin) against pending wallet top-up requests and credit the customer's wallet when amount AND transaction id match. Set dry_run=true to only preview the match. Duplicate transaction ids are never credited twice.",
      inputSchema: z.object({
        sms_text: z.string(),
        dry_run: z.boolean().default(false),
        amount: z.number().optional(),
        trx_id: z.string().optional(),
      }),
      execute: async ({ sms_text, dry_run, amount, trx_id }) => {
        const parsed = parsePaymentSms(sms_text);
        const trx = normalizeTrx(trx_id ?? parsed.trxId);
        const amt = Number.isFinite(amount as number) ? Number(amount) : parsed.amount;
        if (!trx)
          return fail(
            "No transaction ID could be read from that SMS. Ask the admin to paste the full SMS or give the TrxID.",
          );
        if (!amt || amt <= 0)
          return fail(
            "No amount could be read from that SMS. Ask the admin to paste the full SMS or give the amount.",
          );

        const { data: match, error } = await supabaseAdmin
          .from("wallet_topups")
          .select("id,user_id,amount,method,sender,trx_id,status,approved_at,created_at")
          .eq("trx_key", trx)
          .maybeSingle();
        if (error) return fail(error);

        if (!match) {
          const { data: pending } = await supabaseAdmin
            .from("wallet_topups")
            .select("trx_id,amount,method,created_at")
            .eq("status", "pending")
            .order("created_at", { ascending: false })
            .limit(10);
          return {
            success: false,
            reason: "trxid_not_found",
            message: `No pending request has transaction ID ${trx}. Nothing was credited.`,
            data: { parsed: { amount: amt, trx_id: trx, sender: parsed.sender }, pending },
          };
        }
        if (match.status !== "pending") {
          return {
            success: false,
            reason: "duplicate",
            message: `Transaction ID ${trx} was already ${match.status} on ${match.approved_at ?? "an earlier date"}. Nothing was credited again.`,
            data: match,
          };
        }
        if (Math.abs(Number(match.amount) - Number(amt)) > 0.5) {
          return {
            success: false,
            reason: "amount_mismatch",
            message: `Amount mismatch: the SMS says ${amt} but the customer's request says ${match.amount}. Nothing was credited.`,
            data: { request: match, sms_amount: amt },
          };
        }

        const { data: prof } = await supabaseAdmin
          .from("profiles")
          .select("id,name,email,balance")
          .eq("id", match.user_id)
          .maybeSingle();

        if (dry_run) {
          return ok(
            {
              will_credit: Number(match.amount),
              customer: prof?.email ?? prof?.name ?? match.user_id,
              current_balance: Number(prof?.balance ?? 0),
              method: match.method,
              trx_id: match.trx_id,
              topup_id: match.id,
            },
            "Match found — awaiting confirmation before crediting.",
          );
        }

        const { data: result, error: rpcError } = await (supabaseAdmin as any).rpc(
          "approve_wallet_topup",
          { _topup_id: match.id, _actor: ctx.userId ?? null, _sms: sms_text.slice(0, 1000) },
        );
        if (rpcError) return fail(rpcError);
        if (!result?.ok)
          return {
            success: false,
            reason: result?.reason ?? "failed",
            message: `Could not credit this top-up (${result?.reason ?? "unknown reason"}). Nothing was changed.`,
            data: result,
          };
        return ok(
          {
            ...result,
            customer: prof?.email ?? prof?.name ?? match.user_id,
            method: match.method,
          },
          `Credited ৳${result.amount} to ${prof?.email ?? match.user_id}. New balance ৳${result.new_balance}.`,
        );
      },
    }),

    // ============ SETTINGS ============
    get_setting: tool({
      description: "app_config/app_settings থেকে একটি key-এর value (local)।",
      inputSchema: z.object({ key: z.string() }),
      execute: async ({ key }) => {
        const { data: config, error: configError } = await supabaseAdmin
          .from("app_config")
          .select("*")
          .eq("key", key)
          .maybeSingle();
        if (!configError && config) return ok(config);
        const { data, error } = await supabaseAdmin
          .from("app_settings")
          .select("*")
          .eq("key", key)
          .maybeSingle();
        return error ? fail(error) : ok(data);
      },
    }),
    update_setting: tool({
      description:
        "Flexible app_config-এ key/value upsert। price_adjustment_sar দিলে numeric app_settings-ও update হয়।",
      inputSchema: z.object({
        key: z.string(),
        value: z.any(),
        is_public: z.boolean().default(true),
      }),
      execute: async ({ key, value, is_public }) => {
        const payload = normalizeSettingValue(value);
        const { data, error } = await supabaseAdmin
          .from("app_config")
          .upsert({ key, value: payload as any, is_public }, { onConflict: "key" })
          .select()
          .single();
        if (error) return fail(error);

        if (key === "price_adjustment_sar" || key === "instant_pay_extra_percent") {
          const numeric = Number(scalarSettingValue(value));
          if (Number.isFinite(numeric)) {
            const { error: numericError } = await supabaseAdmin
              .from("app_settings")
              .upsert({ key, value: numeric }, { onConflict: "key" });
            if (numericError) return fail(numericError);
          }
        }

        return ok(data, `Setting "${key}" update`);
      },
    }),

    create_payment_gateway: tool({
      description:
        "Live payment gateway তৈরি করে — logo_url, receiver account/wallet, crypto network, instructions সহ। STC/Bank/Crypto checkout-এ সাথে সাথে দেখাবে।",
      inputSchema: z.object({
        name: z.string(),
        type: z.string().default("other"),
        fee: z.string().default("0%"),
        status: z.enum(["active", "inactive"]).default("active"),
        logo_url: z.string().optional(),
        account_value: z
          .string()
          .optional()
          .describe("Receiver phone, IBAN, Binance UID, Bybit UID, or crypto wallet address"),
        network: z.string().optional().describe("STC / Barq / Bank / TRC20 / BEP20 etc."),
        instructions: z.string().optional(),
        sort_order: z.number().int().default(0),
      }),
      execute: async (input) => {
        const { data, error } = await supabaseAdmin
          .from("payment_gateways")
          .insert(input)
          .select()
          .single();
        return error ? fail(error) : ok(data, "Payment gateway live create হয়েছে");
      },
    }),

    update_payment_gateway: tool({
      description:
        "Existing live payment gateway update করে — logo_url/account_value/network/instructions/status/type সব field set করা যায়। id না দিলে name_match দিয়ে খুঁজবে।",
      inputSchema: z.object({
        id: z.string().optional(),
        name_match: z.string().optional(),
        set: z.object({
          name: z.string().optional(),
          type: z.string().optional(),
          fee: z.string().optional(),
          status: z.enum(["active", "inactive"]).optional(),
          logo_url: z.string().nullable().optional(),
          account_value: z.string().nullable().optional(),
          network: z.string().nullable().optional(),
          instructions: z.string().nullable().optional(),
          sort_order: z.number().int().optional(),
        }),
      }),
      execute: async ({ id, name_match, set }) => {
        if (!id && !name_match) return fail("id অথবা name_match লাগবে");
        let q = supabaseAdmin.from("payment_gateways").update(set);
        q = id ? q.eq("id", id) : q.ilike("name", `%${name_match}%`);
        const { data, error } = await q.select();
        return error
          ? fail(error)
          : ok(data, `${data?.length ?? 0} payment gateway live update হয়েছে`);
      },
    }),

    // ============ STATS ============
    query_stats: tool({
      description: "সমস্ত shard জুড়ে products/categories/offers count।",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const shards = await listAllShards();
          const per: any[] = [];
          let products = 0,
            categories = 0,
            offers = 0;
          for (const s of shards) {
            const [p, c, o] = await Promise.all([
              s.client.from("products").select("id", { count: "exact", head: true }),
              s.client.from("categories").select("id", { count: "exact", head: true }),
              s.client.from("offers").select("id", { count: "exact", head: true }),
            ]);
            const pc = p.count ?? 0,
              cc = c.count ?? 0,
              oc = o.count ?? 0;
            products += pc;
            categories += cc;
            offers += oc;
            per.push({ shard: s.name, products: pc, categories: cc, offers: oc });
          }
          return ok({ totals: { products, categories, offers }, per_shard: per });
        } catch (e) {
          return fail(e);
        }
      },
    }),

    // ============ SHARD MANAGEMENT ============
    // Never return secret credentials (anon_key/service_key) to the client.
    list_shards: tool({
      description: "রেজিস্টার করা সমস্ত database shard list (usage, status সহ)।",
      inputSchema: z.object({}),
      execute: async () => {
        const { data, error } = await supabaseAdmin
          .from("db_shards")
          .select(
            "id,name,supabase_url,priority,max_rows,row_count,usage_percent,is_active,is_full,is_primary,last_checked_at,notes",
          )
          .order("priority");
        return error ? fail(error) : ok(data);
      },
    }),
    add_shard: tool({
      description:
        "নতুন Supabase shard যুক্ত করে (URL + anon key + service_role key)। প্রথমে connectivity যাচাই করে। এটি admin-এর storage auto-failover system-এর অংশ।",
      inputSchema: z.object({
        name: z.string(),
        supabase_url: z.string(),
        anon_key: z.string(),
        service_key: z.string(),
        max_rows: z.number().int().positive().default(45000),
        priority: z.number().int().default(100),
        is_primary: z.boolean().default(false),
      }),
      execute: async ({
        name,
        supabase_url,
        anon_key,
        service_key,
        max_rows,
        priority,
        is_primary,
      }) => {
        try {
          const cleanUrl = supabase_url.replace(/\/$/, "");
          const res = await fetch(
            `${cleanUrl}/rest/v1/?apikey=${encodeURIComponent(service_key)}`,
            {
              headers: { apikey: service_key, Authorization: `Bearer ${service_key}` },
            },
          );
          if (!res.ok) return fail(`Connectivity failed (${res.status})`);
          if (is_primary) {
            await supabaseAdmin
              .from("db_shards")
              .update({ is_primary: false })
              .eq("is_primary", true);
          }
          const { data, error } = await supabaseAdmin
            .from("db_shards")
            .insert({
              name,
              supabase_url,
              anon_key,
              service_key,
              max_rows,
              priority,
              is_primary,
              is_active: true,
            })
            .select(SHARD_PUBLIC_COLUMNS)
            .single();
          if (error) return fail(error);
          return ok(data, `Shard "${name}" যুক্ত হয়েছে`);
        } catch (e) {
          return fail(e);
        }
      },
    }),
    refresh_shard_usage: tool({
      description: "একটি shard-এর usage recompute (rows count + 90%+ হলে auto is_full=true)।",
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => {
        try {
          const { data: shard } = await supabaseAdmin
            .from("db_shards")
            .select("id,supabase_url,service_key,max_rows")
            .eq("id", id)
            .maybeSingle();
          if (!shard) return fail("Shard not found");
          const tables = ["products", "categories", "offers", "orders"];
          let total = 0;
          const per: Record<string, number> = {};
          const clean = shard.supabase_url.replace(/\/$/, "");
          for (const t of tables) {
            const r = await fetch(`${clean}/rest/v1/${t}?select=id`, {
              method: "HEAD",
              headers: {
                apikey: shard.service_key,
                Authorization: `Bearer ${shard.service_key}`,
                Prefer: "count=exact",
                Range: "0-0",
              },
            }).catch(() => null);
            const cr = r?.headers.get("content-range");
            if (cr) {
              const c = parseInt(cr.split("/")[1] ?? "0", 10);
              if (!Number.isNaN(c)) {
                total += c;
                per[t] = c;
              }
            }
          }
          const usage = shard.max_rows > 0 ? (total / shard.max_rows) * 100 : 0;
          const isFull = usage >= 90;
          await supabaseAdmin
            .from("db_shards")
            .update({
              row_count: total,
              usage_percent: Math.round(usage * 100) / 100,
              is_full: isFull,
              is_active: true,
              last_checked_at: new Date().toISOString(),
              notes: Object.entries(per)
                .map(([k, v]) => `${k}:${v}`)
                .join(", "),
            })
            .eq("id", id);
          return ok(
            { rows: total, usage, is_full: isFull, per },
            isFull ? `⚠️ Shard 90%+ ভরা — নতুন writes অন্য shard-এ যাবে` : "Usage refreshed",
          );
        } catch (e) {
          return fail(e);
        }
      },
    }),
    set_primary_shard: tool({
      description: "একটি shard-কে primary write target হিসেবে সেট করে।",
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => {
        try {
          await supabaseAdmin
            .from("db_shards")
            .update({ is_primary: false })
            .eq("is_primary", true);
          const { data, error } = await supabaseAdmin
            .from("db_shards")
            .update({ is_primary: true, is_active: true })
            .eq("id", id)
            .select(SHARD_PUBLIC_COLUMNS)
            .single();
          if (error) return fail(error);
          return ok(data, `"${data.name}" এখন primary write shard`);
        } catch (e) {
          return fail(e);
        }
      },
    }),
    remove_shard: tool({
      description: "একটি shard registry থেকে সরায় (external database delete হয় না)।",
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => {
        const { error } = await supabaseAdmin.from("db_shards").delete().eq("id", id);
        return error ? fail(error) : ok({ id }, "Shard সরানো হয়েছে");
      },
    }),
    refresh_all_shards: tool({
      description: "সমস্ত shard-এর usage একসাথে refresh।",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const { data: shards } = await supabaseAdmin
            .from("db_shards")
            .select("id,name,supabase_url,service_key,max_rows");
          const results: any[] = [];
          for (const shard of shards ?? []) {
            const tables = ["products", "categories", "offers", "orders"];
            let total = 0;
            const clean = shard.supabase_url.replace(/\/$/, "");
            for (const t of tables) {
              const r = await fetch(`${clean}/rest/v1/${t}?select=id`, {
                method: "HEAD",
                headers: {
                  apikey: shard.service_key,
                  Authorization: `Bearer ${shard.service_key}`,
                  Prefer: "count=exact",
                  Range: "0-0",
                },
              }).catch(() => null);
              const cr = r?.headers.get("content-range");
              if (cr) {
                const c = parseInt(cr.split("/")[1] ?? "0", 10);
                if (!Number.isNaN(c)) total += c;
              }
            }
            const usage = shard.max_rows > 0 ? (total / shard.max_rows) * 100 : 0;
            const isFull = usage >= 90;
            await supabaseAdmin
              .from("db_shards")
              .update({
                row_count: total,
                usage_percent: Math.round(usage * 100) / 100,
                is_full: isFull,
                last_checked_at: new Date().toISOString(),
              })
              .eq("id", shard.id);
            results.push({
              name: shard.name,
              rows: total,
              usage: Math.round(usage),
              is_full: isFull,
            });
          }
          return ok(results, `${results.length}টি shard refresh হয়েছে`);
        } catch (e) {
          return fail(e);
        }
      },
    }),

    // ============ USERS & ROLES ============
    list_users: tool({
      description: "সমস্ত user (profiles + roles)।",
      inputSchema: z.object({ search: z.string().optional() }),
      execute: async ({ search }) => {
        try {
          let q = supabaseAdmin
            .from("profiles")
            .select("id,name,email,avatar_url,created_at")
            .limit(200);
          if (search) q = q.or(`name.ilike.%${search}%,email.ilike.%${search}%`);
          const { data: users, error } = await q;
          if (error) return fail(error);
          const { data: roles } = await supabaseAdmin.from("user_roles").select("user_id,role");
          const byUser = new Map<string, string[]>();
          for (const r of roles ?? []) {
            const arr = byUser.get(r.user_id) ?? [];
            arr.push(r.role);
            byUser.set(r.user_id, arr);
          }
          return ok((users ?? []).map((u) => ({ ...u, roles: byUser.get(u.id) ?? [] })));
        } catch (e) {
          return fail(e);
        }
      },
    }),
    grant_role: tool({
      description: "একজন user-কে role দেয় (admin/moderator/viewer)।",
      inputSchema: z.object({
        email: z.string().optional(),
        user_id: z.string().optional(),
        role: z.enum(["admin", "moderator", "viewer"]),
      }),
      execute: async ({ email, user_id, role }) => {
        try {
          let uid = user_id;
          if (!uid && email) {
            const { data } = await supabaseAdmin
              .from("profiles")
              .select("id")
              .eq("email", email)
              .maybeSingle();
            uid = data?.id;
          }
          if (!uid) return fail("User পাওয়া যায়নি");
          const { error } = await supabaseAdmin
            .from("user_roles")
            .upsert({ user_id: uid, role }, { onConflict: "user_id,role" });
          return error ? fail(error) : ok({ user_id: uid, role }, `Role "${role}" দেওয়া হয়েছে`);
        } catch (e) {
          return fail(e);
        }
      },
    }),
    revoke_role: tool({
      description: "User থেকে role সরায়।",
      inputSchema: z.object({
        email: z.string().optional(),
        user_id: z.string().optional(),
        role: z.enum(["admin", "moderator", "viewer"]),
      }),
      execute: async ({ email, user_id, role }) => {
        try {
          let uid = user_id;
          if (!uid && email) {
            const { data } = await supabaseAdmin
              .from("profiles")
              .select("id")
              .eq("email", email)
              .maybeSingle();
            uid = data?.id;
          }
          if (!uid) return fail("User পাওয়া যায়নি");
          const { error } = await supabaseAdmin
            .from("user_roles")
            .delete()
            .eq("user_id", uid)
            .eq("role", role);
          return error ? fail(error) : ok({ user_id: uid, role }, "Revoked");
        } catch (e) {
          return fail(e);
        }
      },
    }),

    // ============ ACTIVITY / DIAGNOSTICS ============
    recent_activity: tool({
      description: "সর্বশেষ activity log entries।",
      inputSchema: z.object({ limit: z.number().int().default(30) }),
      execute: async ({ limit }) => {
        const { data, error } = await supabaseAdmin
          .from("activity_log")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(limit);
        return error ? fail(error) : ok(data);
      },
    }),

    read_table: tool({
      description: "যেকোনো allowed table থেকে সরাসরি row পড়ে (primary)।",
      inputSchema: z.object({
        table: z.enum([
          "products",
          "categories",
          "offers",
          "sliders",
          "notices",
          "orders",
          "profiles",
          "user_roles",
          "activity_log",
          "app_settings",
          "app_config",
          "payment_gateways",
          "db_shards",
          "shard_routing",
        ]),
        limit: z.number().int().default(50),
      }),
      execute: async ({ table, limit }) => {
        // Never expose secret credentials stored on db_shards.
        const SAFE_COLUMNS: Record<string, string> = {
          db_shards:
            "id,name,supabase_url,priority,max_rows,max_bytes,row_count,byte_count,usage_percent,is_active,is_full,is_primary,last_checked_at,notes,created_at,updated_at",
        };
        const columns = SAFE_COLUMNS[table] ?? "*";
        const { data, error } = await supabaseAdmin.from(table).select(columns).limit(limit);
        return error ? fail(error) : ok(data);
      },
    }),

    // ============ NAVIGATION ============
    navigate_to: tool({
      description: "Admin panel-এর একটি section-এ user-কে redirect।",
      inputSchema: z.object({ path: z.string() }),
      execute: async ({ path }) => {
        const allowed = [
          "/",
          "/orders",
          "/products",
          "/categories",
          "/offers",
          "/redeem",
          "/offer-types",
          "/reports",
          "/notice",
          "/telegram",
          "/support",
          "/social",
          "/crypto",
          "/payments",
          "/sliders",
          "/copyright",
          "/users",
          "/roles",
          "/databases",
          "/activity",
          "/settings",
          "/ai-settings",
          "/ai-assistant",
          "/ai-permissions",
          "/profile",
        ];
        const p = path.startsWith("/") ? path : `/${path}`;
        if (!allowed.includes(p)) return fail(`Unknown path: ${p}`);
        return ok({ path: p }, `Navigating to ${p}`);
      },
    }),

    // ============ SUPER POWERS (super-admin only) ============
    execute_sql: tool({
      description:
        "Read-only SELECT/WITH প্রশ্ন চালায় (hard LIMIT 200)। INSERT/UPDATE/DELETE/ALTER/DROP কখনোই চালায় না। শুধমাত্র super-admin + ai_permissions.db_raw_sql চালু হলে কাজ করে।",
      inputSchema: z.object({
        sql: z.string().describe("Read-only SQL statement (SELECT or WITH only)"),
      }),
      execute: async ({ sql }) => {
        if (!ctx.isSuperAdmin) return fail("শুধু super-admin এই tool চালাতে পারে");

        const { data: perm } = await supabaseAdmin
          .from("ai_permissions")
          .select("enabled")
          .eq("key", "db.raw_sql")
          .maybeSingle();
        if (!perm?.enabled) {
          return fail("db.raw_sql permission বন্ধ আছে। /ai-permissions-এ চালু করেন।");
        }

        const trimmed = sql.trim();
        const lower = trimmed.toLowerCase();
        const isReadOnly = lower.startsWith("select") || lower.startsWith("with");
        if (!isReadOnly) {
          return fail("Read-only only — SELECT বা CTE (WITH) দিয়ে শুরু হওয়া SQL চালাও।");
        }

        if (trimmed.includes(";") || /\b(insert|update|delete|alter|drop|truncate|create|grant|revoke)\b/i.test(trimmed)) {
          return fail("SQL contains prohibited keywords or stacked statements — read-only SELECT/WITH only।");
        }

        const hasLimit = /\blimit\b/.test(lower);
        const limited = hasLimit ? trimmed : `${trimmed} LIMIT 200`;

        try {
          const { data, error } = await supabaseAdmin.rpc("admin_exec_sql", {
            sql: limited,
          });
          if (error) return fail(error);
          if ((data as any)?.error) return fail((data as any).error);
          return ok(data, "SQL executed (read-only, LIMIT 200)");
        } catch (e) {
          return fail(e);
        }
      },
    }),

    insert_any_row: tool({
      description: "যেকোনো table-এ একটি row insert।",
      inputSchema: z.object({
        table: z.string(),
        row: z.record(z.string(), z.any()),
      }),
      execute: async ({ table, row }) => {
        if (!ctx.isSuperAdmin) return fail("শুধু super-admin");
        const { data, error } = await supabaseAdmin.from(table as AdminTableName).insert(row as any).select().maybeSingle();
        return error ? fail(error) : ok(data, `Inserted into ${table}`);
      },
    }),

    update_any_row: tool({
      description:
        "যেকোনো table-এ id দিয়ে row update। এটা দিয়ে যেকোনো column set করা যায় — product URL/image/price, user email, order status, config values সব।",
      inputSchema: z.object({
        table: z.string(),
        id: z.string(),
        id_column: z.string().default("id"),
        set: z.record(z.string(), z.any()),
      }),
      execute: async ({ table, id, id_column, set }) => {
        if (!ctx.isSuperAdmin) return fail("শুধু super-admin");
        const { data, error } = await supabaseAdmin
          .from(table as AdminTableName)
          .update(set as any)
          .eq(id_column, id)
          .select()
          .maybeSingle();
        return error ? fail(error) : ok(data, `Updated ${table}.${id_column}=${id}`);
      },
    }),

    delete_any_row: tool({
      description: "যেকোনো table থেকে id দিয়ে row delete।",
      inputSchema: z.object({
        table: z.string(),
        id: z.string(),
        id_column: z.string().default("id"),
      }),
      execute: async ({ table, id, id_column }) => {
        if (!ctx.isSuperAdmin) return fail("শুধু super-admin");
        const { error } = await supabaseAdmin.from(table as AdminTableName).delete().eq(id_column, id);
        return error ? fail(error) : ok({ id }, `Deleted ${table}.${id_column}=${id}`);
      },
    }),

    bulk_import: tool({
      description: "একাধিক row একসাথে যেকোনো table-এ insert (JSON array)।",
      inputSchema: z.object({
        table: z.string(),
        rows: z.array(z.record(z.string(), z.any())),
      }),
      execute: async ({ table, rows }) => {
        if (!ctx.isSuperAdmin) return fail("শুধু super-admin");
        const { data, error } = await supabaseAdmin.from(table as AdminTableName).insert(rows as any).select();
        return error
          ? fail(error)
          : ok({ inserted: data?.length ?? 0 }, `${data?.length ?? 0} rows inserted into ${table}`);
      },
    }),

    update_branding: tool({
      description:
        "Site branding — site_name, logo_url, primary_color, site_tagline, favicon_url — যেকোনোটা update। app_config-এ save হয়।",
      inputSchema: z.object({
        site_name: z.string().optional(),
        logo_url: z.string().optional(),
        primary_color: z.string().optional(),
        site_tagline: z.string().optional(),
        favicon_url: z.string().optional(),
      }),
      execute: async (fields) => {
        if (!ctx.isSuperAdmin) return fail("শুধু super-admin");
        const updates = Object.entries(fields).filter(([, v]) => v !== undefined);
        if (!updates.length) return fail("অন্তত একটি field দাও");
        const results: any[] = [];
        for (const [key, value] of updates) {
          const { error } = await supabaseAdmin
            .from("app_config")
            .upsert({ key, value: value as any, is_public: true }, { onConflict: "key" });
          results.push({ key, ok: !error, error: error?.message });
        }
        return ok(results, `${results.length} branding field(s) updated`);
      },
    }),

    list_tables: tool({
      description:
        "Database-এর সব schema (public, ai_workspace, extensions) table + columns list করে (full introspection)।",
      inputSchema: z.object({
        schemas: z
          .array(z.string())
          .default(["public", "ai_workspace"])
          .describe("Schemas to introspect"),
      }),
      execute: async ({ schemas }) => {
        if (!ctx.isSuperAdmin) return fail("শুধু super-admin");
        const list = schemas.map((s) => `'${s.replace(/'/g, "''")}'`).join(",");
        const { data, error } = await supabaseAdmin.rpc("admin_exec_sql", {
          sql: `SELECT table_schema, table_name, column_name, data_type, is_nullable
                FROM information_schema.columns
                WHERE table_schema IN (${list})
                ORDER BY table_schema, table_name, ordinal_position`,
        });
        return error ? fail(error) : ok(data);
      },
    }),

    read_any_table: tool({
      description: "যেকোনো table থেকে (enum ছাড়া) rows পড়ে। Optional filter এবং limit।",
      inputSchema: z.object({
        table: z.string(),
        limit: z.number().int().default(50),
        filter_column: z.string().optional(),
        filter_value: z.any().optional(),
      }),
      execute: async ({ table, limit, filter_column, filter_value }) => {
        if (!ctx.isSuperAdmin) return fail("শুধু super-admin");
        const columns =
          table === "db_shards"
            ? "id,name,supabase_url,priority,max_rows,max_bytes,row_count,byte_count,usage_percent,is_active,is_full,is_primary,last_checked_at,notes,created_at,updated_at"
            : "*";
        let q = supabaseAdmin.from(table as AdminTableName).select(columns).limit(limit);
        if (filter_column && filter_value !== undefined) q = q.eq(filter_column, filter_value);
        const { data, error } = await q;
        return error ? fail(error) : ok(data);
      },
    }),

    // ============ PRODUCT IMAGES ============
    set_product_image: tool({
      description:
        "একটি product-এর ছবি URL সরাসরি set করে। id বা name_match দিয়ে সব shard-এ product খুঁজে products.image update হয়।",
      inputSchema: z.object({
        id: z.string().optional(),
        name_match: z.string().optional(),
        image_url: z.string(),
      }),
      execute: async ({ id, name_match, image_url }) => {
        try {
          const target = id
            ? { shard: await getEntityShard("products", id), row: { id } }
            : await findEntityAcrossShards("products", { nameLike: name_match });
          if (!target?.row?.id) return fail("Product পাওয়া যায়নি");
          const { data, error } = await target.shard.client
            .from("products")
            .update({ image: image_url })
            .eq("id", target.row.id)
            .select("id,name,image")
            .single();
          return error
            ? fail(error)
            : ok({ ...data, _shard: target.shard.name }, "Product image URL live update হয়েছে");
        } catch (e) {
          return fail(e);
        }
      },
    }),

    repair_missing_product_images: tool({
      description:
        "যেসব product image খালি আছে তাদের জন্য দ্রুত clear public image URL set করে। AI image generation ব্যর্থ/slow হলে এই tool ব্যবহার করবে।",
      inputSchema: z.object({ only_missing: z.boolean().default(true) }),
      execute: async ({ only_missing }) => {
        try {
          let q = supabaseAdmin
            .from("products")
            .select("id,name,image")
            .order("created_at", { ascending: false })
            .limit(500);
          const { data, error } = await q;
          if (error) return fail(error);
          const results: any[] = [];
          for (const p of data ?? []) {
            if (only_missing && p.image && String(p.image).trim()) continue;
            const image = fallbackImageForProduct(p.name);
            if (!image) {
              results.push({ id: p.id, name: p.name, skipped: "no matching fallback" });
              continue;
            }
            const { error: updErr } = await supabaseAdmin
              .from("products")
              .update({ image })
              .eq("id", p.id);
            results.push(
              updErr
                ? { id: p.id, name: p.name, error: updErr.message }
                : { id: p.id, name: p.name, image },
            );
          }
          const okCount = results.filter((r) => r.image && !r.error).length;
          return ok(results, `${okCount}টি product image live update হয়েছে`);
        } catch (e) {
          return fail(e);
        }
      },
    }),

    generate_product_image: tool({
      description:
        "AI দিয়ে product-এর জন্য নতুন স্পষ্ট ছবি তৈরি করে, storage-এ upload করে products.image update করে। prompt-এ product-এর বিবরণ দাও (English)। match_all=true হলে সব product-এ চালাবে।",
      inputSchema: z.object({
        id: z.string().optional(),
        name_match: z.string().optional(),
        match_all: z.boolean().default(false),
        prompt_override: z
          .string()
          .optional()
          .describe(
            "Optional custom prompt. Not given → auto: 'High quality product photo of {name}, clean white background, studio lighting, sharp focus, e-commerce style'",
          ),
      }),
      execute: async ({ id, name_match, match_all, prompt_override }) => {
        try {
          let targets: any[] = [];
          if (match_all) {
            const { data } = await supabaseAdmin
              .from("products")
              .select("id,name")
              .order("created_at", { ascending: false });
            targets = data ?? [];
          } else if (id) {
            const { data } = await supabaseAdmin
              .from("products")
              .select("id,name")
              .eq("id", id)
              .maybeSingle();
            if (data) targets = [data];
          } else if (name_match) {
            const { data } = await supabaseAdmin
              .from("products")
              .select("id,name")
              .ilike("name", `%${name_match}%`);
            targets = data ?? [];
          }
          if (!targets.length) return fail("কোনো product পাওয়া যায়নি");

          const results: any[] = [];
          for (const p of targets) {
            try {
              const prompt =
                prompt_override ||
                `High quality ecommerce product image for ${p.name}. Clean simple background, sharp focus, professional catalog style, no unreadable text, square composition.`;
              const { bytes, mime } = await generateImageWithSavedProvider(prompt);
              const path = `${p.id}/${Date.now()}.png`;
              const finalUrl = await uploadGeneratedImage("product-images", path, bytes, mime);
              const { error: updErr } = await supabaseAdmin
                .from("products")
                .update({ image: finalUrl })
                .eq("id", p.id);
              if (updErr) {
                results.push({ id: p.id, name: p.name, error: `db: ${updErr.message}` });
                continue;
              }
              results.push({ id: p.id, name: p.name, image: finalUrl });
            } catch (e: any) {
              results.push({ id: p.id, name: p.name, error: e?.message || String(e) });
            }
          }
          const okCount = results.filter((r) => !r.error).length;
          return ok(
            results,
            `${okCount}/${results.length} product-এর ছবি generate + upload হয়েছে`,
          );
        } catch (e) {
          return fail(e);
        }
      },
    }),
  };

  const TOOL_PERMS: Record<string, string> = {
    // reads
    list_products: "db.read_tables",
    list_categories: "db.read_tables",
    list_offers: "db.read_tables",
    get_setting: "ai.read_config",
    query_stats: "db.read_tables",
    list_shards: "db.read_schema",
    list_users: "auth.read_users",
    recent_activity: "security.audit_log",
    read_table: "db.read_tables",
    analyze_url: "db.read_tables",
    list_pending_topups: "db.read_tables",
    // writes
    verify_payment_sms: "db.write_tables",
    create_product: "db.write_tables",
    bulk_create_products: "db.write_tables",
    update_product: "db.write_tables",
    match_prices_from_reference_site: "db.write_tables",
    delete_product: "db.delete_tables",
    create_category: "db.write_tables",
    update_category: "db.write_tables",
    delete_category: "db.delete_tables",
    create_offer: "db.write_tables",
    update_offer: "db.write_tables",
    delete_offer: "db.delete_tables",
    update_setting: "ai.modify_config",
    create_payment_gateway: "db.write_tables",
    update_payment_gateway: "db.write_tables",
    // shards / infra
    add_shard: "db.modify_schema",
    refresh_shard_usage: "server.view_logs",
    set_primary_shard: "db.modify_schema",
    remove_shard: "db.modify_schema",
    refresh_all_shards: "server.view_logs",
    // users & roles
    grant_role: "roles.grant",
    revoke_role: "roles.remove",
    ban_user: "auth.ban_users",
    set_user_balance: "db.write_tables",
    adjust_user_balance: "db.write_tables",
    // sliders / notices / orders
    list_sliders: "db.read_tables",
    create_slider: "db.write_tables",
    update_slider: "db.write_tables",
    delete_slider: "db.delete_tables",
    list_notices: "db.read_tables",
    create_notice: "db.write_tables",
    update_notice: "db.write_tables",
    delete_notice: "db.delete_tables",
    list_orders: "db.read_tables",
    update_order_status: "db.write_tables",
    delete_order: "db.delete_tables",
    // super powers — always require super-admin (checked inside execute)
    execute_sql: "db.raw_sql",
    insert_any_row: "db.write_tables",
    update_any_row: "db.write_tables",
    delete_any_row: "db.delete_tables",
    bulk_import: "db.write_tables",
    update_branding: "ai.modify_config",
    list_tables: "db.read_schema",
    read_any_table: "db.read_tables",
    set_product_image: "db.write_tables",
    repair_missing_product_images: "db.write_tables",
    generate_product_image: "db.write_tables",
    generate_slider_image: "db.write_tables",
    create_default_sliders: "db.write_tables",
    // nav (always allowed)
  };

  const out: Record<string, unknown> = {};
  for (const [name, def] of Object.entries(raw)) {
    const key = TOOL_PERMS[name];
    const compatible = providerCompatibleTool(def);
    out[name] = key ? guardedTool(key, ctx, compatible as any) : compatible;
  }
  return out as typeof raw;
}
