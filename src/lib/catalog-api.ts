import { supabase } from "@/integrations/supabase/client";
import { normalizePackagePrices } from "@/lib/price";
import { normalizeProductFields } from "@/lib/product-fields";
import { legacyImageFallback, resolveStorageImage } from "@/lib/storage-url";
import type { CatalogCategory, Product } from "@/lib/catalog.types";
import { JINESHOP_CATEGORIES, JINESHOP_PRODUCTS } from "@/lib/jineshop-catalog";

/**
 * The ONE place the storefront reads its catalog (products + categories) from.
 */

type DbProduct = {
  id: string;
  name: string;
  slug: string | null;
  category_key: string | null;
  icon: string | null;
  image: string | null;
  gradient: string | null;
  packages: unknown;
  price: number | string | null;
  input_label: string | null;
  input_placeholder: string | null;
  input_fields?: unknown;
  rules: unknown;
  description: string | null;
  delivery_time: string | null;
  video_url?: string | null;
  external_url?: string | null;
  status: string;
  categories?: { slug?: string | null; name?: string | null } | null;
};

const PRODUCT_COLUMNS =
  "id,name,slug,category_key,icon,image,gradient,packages,price,input_label,input_placeholder,input_fields,rules,description,delivery_time,video_url,external_url,status,categories(slug,name)";

// Purely visual defaults for products that have no gradient of their own.
const GRADIENT_BY_CATEGORY: Record<string, string> = {
  "ff-top-up": "from-indigo-600 to-violet-800",
  "games-top-up": "from-amber-500 to-orange-700",
  "coins-recharge": "from-sky-500 to-blue-700",
  subscription: "from-sky-500 to-indigo-700",
  "gift-cards": "from-slate-700 to-zinc-900",
  vpn: "from-blue-700 to-indigo-900",
  "special-offers": "from-orange-500 to-amber-700",
  social: "from-pink-500 to-rose-600",
  accessories: "from-amber-500 to-orange-700",
  other: "from-slate-600 to-zinc-900",
};
const DEFAULT_GRADIENT = "from-slate-600 to-zinc-900";

const DEFAULT_RULES = [
  "Always provide the correct link / ID / username when ordering.",
  "Refunds are not available for orders placed with wrong information.",
  "Support is available on WhatsApp for any order issue.",
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CATALOG_TIMEOUT_MS = 5000;

function timeoutAfter(ms: number): Promise<never> {
  return new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`Catalog request timed out after ${ms}ms`)), ms),
  );
}

function normalizeCategory(row: DbProduct): string {
  const raw = (row.category_key || row.categories?.slug || row.categories?.name || "other")
    .toString()
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");
  if (raw === "subscriptions") return "subscription";
  if (raw === "vpn-collections" || raw === "premium-vpn") return "vpn";
  if (raw === "spacial-offers") return "special-offers";
  return raw;
}

function normalizePackages(row: DbProduct) {
  type PackageEntry = { label?: string; name?: string; price?: number | string };
  const fromDb = Array.isArray(row.packages)
    ? (row.packages as PackageEntry[])
        .map((p) => ({
          label: String(p?.label || p?.name || "Package"),
          price: Number(p?.price ?? 0),
        }))
        .filter((p) => p.label.trim() && Number.isFinite(p.price))
    : [];
  const packages = fromDb.length ? fromDb : [{ label: "", price: Number(row.price ?? 0) || 0 }];
  return normalizePackagePrices(packages);
}

export function mapDbProduct(row: DbProduct): Product {
  const slug = row.slug?.trim() || row.id;
  const canonical = JINESHOP_PRODUCTS.find((p) => p.slug === slug);
  const category = canonical?.category || normalizeCategory(row);
  return {
    slug,
    name: canonical?.name || row.name.replace(/SMFTA SHOP|MSFTA SHOP/gi, "JineShop"),
    category,
    icon: row.icon?.trim() || canonical?.icon || "🛍️",
    image: canonical?.image || resolveStorageImage(row.image),
    imageFallback: canonical?.imageFallback || legacyImageFallback(row.image),
    gradient:
      row.gradient?.trim() ||
      canonical?.gradient ||
      GRADIENT_BY_CATEGORY[category] ||
      DEFAULT_GRADIENT,
    packages:
      slug === "free-fire-bd" && canonical ? canonical.packages : normalizePackages(row),
    inputLabel: canonical?.inputLabel || row.input_label?.trim() || "আপনার ইউ আইডি দিন",
    inputPlaceholder:
      canonical?.inputPlaceholder || row.input_placeholder?.trim() || "আপনার ইউ আইডি দিন",
    inputFields: normalizeProductFields(row.input_fields),
    rules:
      canonical?.rules ||
      (Array.isArray(row.rules) && row.rules.length
        ? row.rules.map((r) => String(r).replace(/SMFTA SHOP|MSFTA SHOP/gi, "JineShop"))
        : DEFAULT_RULES),
    description: canonical?.description || row.description?.trim() || undefined,
    deliveryTime: canonical?.deliveryTime || row.delivery_time?.trim() || "২ সেকেন্ডে টপআপ",
    videoUrl: row.video_url?.trim() || undefined,
    externalUrl: row.external_url?.trim() || undefined,
  };
}

export async function fetchProducts(): Promise<Product[]> {
  let dbProducts: Product[] = [];
  try {
    const { data, error } = await Promise.race([
      supabase
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .abortSignal(AbortSignal.timeout(CATALOG_TIMEOUT_MS)),
      timeoutAfter(CATALOG_TIMEOUT_MS),
    ]);
    if (!error && data) {
      dbProducts = (data as unknown as DbProduct[]).map(mapDbProduct);
    }
  } catch {
    dbProducts = [];
  }
  const allowedCategories = new Set<string>(JINESHOP_CATEGORIES.map((c) => c.key));
  const bySlug = new Map<string, Product>();
  for (const p of JINESHOP_PRODUCTS) {
    bySlug.set(p.slug, p);
  }
  for (const lp of dbProducts) {
    if (lp.slug === "freefire-unipin" || !allowedCategories.has(lp.category)) continue;
    if (bySlug.has(lp.slug)) {
      const base = bySlug.get(lp.slug)!;
      bySlug.set(lp.slug, {
        ...base,
        ...lp,
        name: base.name,
        category: base.category,
        image: base.image,
        imageFallback: base.imageFallback,
        stock: lp.stock != null && lp.stock > 0 ? lp.stock : (base.stock ?? null),
        packages: lp.slug === "free-fire-bd" ? base.packages : lp.packages,
      });
    } else {
      bySlug.set(lp.slug, lp);
    }
  }
  return Array.from(bySlug.values());
}

export async function fetchProductBySlug(slug: string): Promise<Product | null> {
  const key = slug.trim();
  if (!key) return null;
  const canonical = JINESHOP_PRODUCTS.find(
    (p) =>
      p.slug === key ||
      (key === "free-fire-bd" && p.slug === "freefire-diamond") ||
      (key === "freefire-unipin" && p.slug === "unipin-voucher"),
  );
  try {
    let q = supabase.from("products").select(PRODUCT_COLUMNS).eq("status", "active");
    q = UUID_RE.test(key) ? q.or(`slug.eq.${key},id.eq.${key}`) : q.eq("slug", key);
    const { data, error } = await Promise.race([
      q.limit(1).abortSignal(AbortSignal.timeout(CATALOG_TIMEOUT_MS)).maybeSingle(),
      timeoutAfter(CATALOG_TIMEOUT_MS),
    ]);
    if (!error && data) {
      const mapped = mapDbProduct(data as unknown as DbProduct);
      if (canonical) {
        return {
          ...canonical,
          ...mapped,
          name: canonical.name,
          category: canonical.category,
          image: canonical.image,
          imageFallback: canonical.imageFallback,
          packages: key === "free-fire-bd" ? canonical.packages : mapped.packages,
        };
      }
      return mapped;
    }
  } catch {
    // Fall back to canonical JineShop catalog product
  }
  return canonical ?? null;
}

export async function fetchCategories(): Promise<CatalogCategory[]> {
  type DbCategory = { slug: string | null; name: string | null; subtitle: string | null };
  let dbCats: CatalogCategory[] = [];
  try {
    const { data, error } = await Promise.race([
      supabase
        .from("categories")
        .select("slug,name,subtitle,sort_order,status")
        .eq("status", "active")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true })
        .abortSignal(AbortSignal.timeout(CATALOG_TIMEOUT_MS)),
      timeoutAfter(CATALOG_TIMEOUT_MS),
    ]);
    if (!error && data) {
      dbCats = (data as DbCategory[])
        .filter((c) => c.slug)
        .map((c) => ({
          key: String(c.slug),
          title: String(c.name ?? c.slug),
          subtitle: c.subtitle ?? undefined,
        }));
    }
  } catch {
    dbCats = [];
  }
  const baseKeys = new Set(JINESHOP_CATEGORIES.map((c) => c.key));
  const extra = dbCats.filter((c) => !baseKeys.has(c.key));
  return [...JINESHOP_CATEGORIES, ...extra];
}

/** Shared react-query definitions so route loaders and components hit the same cache. */
export const catalogQueries = {
  products: {
    queryKey: ["live-catalog-products"] as const,
    queryFn: fetchProducts,
    staleTime: 15_000,
  },
  categories: {
    queryKey: ["live-catalog-categories"] as const,
    queryFn: fetchCategories,
    staleTime: 15_000,
  },
};
