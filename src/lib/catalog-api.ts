import { supabase } from "@/integrations/supabase/client";
import { normalizePackagePrices } from "@/lib/price";
import { normalizeProductFields } from "@/lib/product-fields";
import { legacyImageFallback, resolveStorageImage } from "@/lib/storage-url";
import type { CatalogCategory, Product } from "@/lib/catalog.types";

/**
 * The ONE place the storefront reads its catalog (products + categories) from.
 * Everything comes from Supabase tables through the public anon client; Row Level
 * Security decides what is visible. Nothing is hardcoded in the bundle.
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
  social: "from-pink-500 to-rose-600",
  subscription: "from-sky-500 to-indigo-700",
  vpn: "from-blue-700 to-indigo-900",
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

// H-3 — ক্যাটালগ কোয়েরিতে টাইমআউট নেই বলে ধীর/অগম্য Supabase-এ
// /topup/* ও /category/* লোডার চিরতরে ঝুলত। ৫s-এ ফেল করলে লোডার
// ফলব্যাক ("প্রোডাক্ট পাওয়া যায়নি" / খালি ক্যাটাগরি) দেখাতে পারে।
// (abortSignal সবসময় maybeSingle()-এর আগে — postgrest টাইপ তাই চায়।)
export const CATALOG_TIMEOUT_MS = 5000;

function timeoutAfter(ms: number): Promise<never> {
  return new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`Catalog request timed out after ${ms}ms`)), ms),
  );
}

function normalizeCategory(row: DbProduct): string {
  return (row.category_key || row.categories?.slug || row.categories?.name || "other")
    .toString()
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");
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
  const category = normalizeCategory(row);
  return {
    slug: row.slug?.trim() || row.id,
    name: row.name,
    category,
    icon: row.icon?.trim() || "🛍️",
    image: resolveStorageImage(row.image),
    imageFallback: legacyImageFallback(row.image),
    gradient: row.gradient?.trim() || GRADIENT_BY_CATEGORY[category] || DEFAULT_GRADIENT,
    packages: normalizePackages(row),
    inputLabel: row.input_label?.trim() || "Account / Link / ID",
    inputPlaceholder: row.input_placeholder?.trim() || "Enter account, link or ID",
    inputFields: normalizeProductFields(row.input_fields),
    rules: Array.isArray(row.rules) && row.rules.length ? row.rules.map(String) : DEFAULT_RULES,
    description: row.description?.trim() || undefined,
    deliveryTime: row.delivery_time?.trim() || "1–6 hours",
    videoUrl: row.video_url?.trim() || undefined,
    externalUrl: row.external_url?.trim() || undefined,
  };
}

export async function fetchProducts(): Promise<Product[]> {
  const { data, error } = await Promise.race([
    supabase
      .from("products")
      .select(PRODUCT_COLUMNS)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .abortSignal(AbortSignal.timeout(CATALOG_TIMEOUT_MS)),
    timeoutAfter(CATALOG_TIMEOUT_MS),
  ]);
  if (error) throw error;
  return ((data ?? []) as unknown as DbProduct[]).map(mapDbProduct);
}

export async function fetchProductBySlug(slug: string): Promise<Product | null> {
  const key = slug.trim();
  if (!key) return null;
  let q = supabase.from("products").select(PRODUCT_COLUMNS).eq("status", "active");
  q = UUID_RE.test(key) ? q.or(`slug.eq.${key},id.eq.${key}`) : q.eq("slug", key);
  const { data, error } = await Promise.race([
    q.limit(1).abortSignal(AbortSignal.timeout(CATALOG_TIMEOUT_MS)).maybeSingle(),
    timeoutAfter(CATALOG_TIMEOUT_MS),
  ]);
  if (error) throw error;
  return data ? mapDbProduct(data as unknown as DbProduct) : null;
}

export async function fetchCategories(): Promise<CatalogCategory[]> {
  type DbCategory = { slug: string | null; name: string | null; subtitle: string | null };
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
  if (error) throw error;
  return ((data ?? []) as DbCategory[])
    .filter((c) => c.slug)
    .map((c) => ({
      key: String(c.slug),
      title: String(c.name ?? c.slug),
      subtitle: c.subtitle ?? undefined,
    }));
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
