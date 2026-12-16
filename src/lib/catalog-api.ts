import { supabase } from "@/lib/db";
import { normalizePackagePrices } from "@/lib/price";
import { normalizeProductFields } from "@/lib/product-fields";
import { priceWithDiscount } from "@/lib/content-protection.schema";
import { legacyImageFallback, resolveStorageImage } from "@/lib/storage-url";
import type { CatalogCategory, Product } from "@/lib/catalog.types";
import { JINESHOP_CATEGORIES, JINESHOP_PRODUCTS } from "@/lib/jineshop-catalog";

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
  stock?: number | null;
  discount_percent?: number | null;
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
  "id,name,slug,category_key,icon,image,gradient,packages,price,stock,discount_percent,input_label,input_placeholder,input_fields,rules,description,delivery_time,video_url,external_url,status,categories(slug,name)";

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

export const CATALOG_TIMEOUT_MS = 5000;

function timeoutAfter(ms: number): Promise<never> {
  return new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`Catalog request timed out after ${ms}ms`)), ms),
  );
}

function normalizeCategory(row: DbProduct): string {
  const raw = (row.categories?.slug || row.category_key || row.categories?.name || "other")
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
  const adjusted = normalizePackagePrices(packages);
  const pct = Number(row.discount_percent ?? 0) || 0;
  if (pct <= 0) return adjusted;
  return adjusted.map((p) => ({
    label: p.label,
    price: priceWithDiscount(p.price, pct),
    originalPrice: p.price,
  }));
}

export function mapDbProduct(row: DbProduct): Product {
  const slug = row.slug?.trim() || row.id;
  const fallback = JINESHOP_PRODUCTS.find((p) => p.slug === slug);
  const category = normalizeCategory(row) || fallback?.category || "other";
  const dbImg = resolveStorageImage(row.image);
  return {
    slug,
    name: row.name?.trim()
      ? row.name.replace(/JineShop|JIN ESHOP|MSFTA SHOP/gi, "SMFTA SHOP")
      : fallback?.name || slug,
    category,
    icon: row.icon?.trim() || fallback?.icon || "🛍️",
    image: dbImg || fallback?.image,
    imageFallback: legacyImageFallback(row.image) || dbImg || fallback?.imageFallback,
    gradient:
      row.gradient?.trim() ||
      fallback?.gradient ||
      GRADIENT_BY_CATEGORY[category] ||
      DEFAULT_GRADIENT,
    packages: normalizePackages(row),
    stock: row.stock == null ? null : Number(row.stock),
    discountPercent: Number(row.discount_percent ?? 0) || 0,
    inputLabel: row.input_label?.trim() || fallback?.inputLabel || "আপনার ইউ আইডি দিন",
    inputPlaceholder:
      row.input_placeholder?.trim() || fallback?.inputPlaceholder || "আপনার ইউ আইডি দিন",
    inputFields: normalizeProductFields(row.input_fields),
    rules:
      Array.isArray(row.rules) && row.rules.length
        ? row.rules.map((r) => String(r).replace(/JineShop|JIN ESHOP|MSFTA SHOP/gi, "SMFTA SHOP"))
        : fallback?.rules || DEFAULT_RULES,
    description: row.description?.trim() || fallback?.description || undefined,
    deliveryTime: row.delivery_time?.trim() || fallback?.deliveryTime || "২ সেকেন্ডে টপআপ",
    videoUrl: row.video_url?.trim() || undefined,
    externalUrl: row.external_url?.trim() || undefined,
  };
}

export async function fetchProducts(): Promise<Product[]> {
  try {
    const { data, error } = await Promise.race([
      supabase
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("status", "active")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .abortSignal(AbortSignal.timeout(CATALOG_TIMEOUT_MS)),
      timeoutAfter(CATALOG_TIMEOUT_MS),
    ]);
    if (!error && Array.isArray(data)) {
      return (data as unknown as DbProduct[]).map(mapDbProduct);
    }
  } catch {
    // fallback below
  }
  return JINESHOP_PRODUCTS;
}

export async function fetchProductBySlug(slug: string): Promise<Product | null> {
  const key = slug.trim();
  if (!key) return null;
  try {
    const { data, error } = await Promise.race([
      supabase
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("status", "active")
        .is("deleted_at", null)
        .or(`slug.eq.${key},id.eq.${key}`)
        .limit(1)
        .abortSignal(AbortSignal.timeout(CATALOG_TIMEOUT_MS))
        .maybeSingle(),
      timeoutAfter(CATALOG_TIMEOUT_MS),
    ]);
    if (!error && data) {
      return mapDbProduct(data as unknown as DbProduct);
    }
  } catch {
    // fallback below
  }
  return (
    JINESHOP_PRODUCTS.find(
      (p) =>
        p.slug === key ||
        (key === "free-fire-bd" && p.slug === "freefire-diamond") ||
        (key === "freefire-unipin" && p.slug === "unipin-voucher"),
    ) ?? null
  );
}

export async function fetchCategories(): Promise<CatalogCategory[]> {
  type DbCategory = { slug: string | null; name: string | null; subtitle: string | null };
  try {
    const { data, error } = await Promise.race([
      supabase
        .from("categories")
        .select("slug,name,subtitle,sort_order,status")
        .eq("status", "active")
        .is("deleted_at", null)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true })
        .abortSignal(AbortSignal.timeout(CATALOG_TIMEOUT_MS)),
      timeoutAfter(CATALOG_TIMEOUT_MS),
    ]);
    if (!error && Array.isArray(data) && data.length > 0) {
      return (data as DbCategory[])
        .filter((c) => c.slug)
        .map((c) => ({
          key: String(c.slug),
          title: String(c.name ?? c.slug),
          subtitle: c.subtitle ?? undefined,
        }));
    }
  } catch {
    // fallback below
  }
  return JINESHOP_CATEGORIES;
}

export const catalogQueries = {
  products: {
    queryKey: ["live-catalog-products"] as const,
    queryFn: fetchProducts,
    staleTime: 3 * 60 * 1000,
  },
  categories: {
    queryKey: ["live-catalog-categories"] as const,
    queryFn: fetchCategories,
    staleTime: 3 * 60 * 1000,
  },
};
