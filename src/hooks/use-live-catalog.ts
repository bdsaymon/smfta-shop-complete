import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { normalizePackagePrices } from "@/lib/price";
import { normalizeProductFields } from "@/lib/product-fields";
import { priceWithDiscount } from "@/lib/content-protection.schema";
// The live catalog is the single source of truth for the shop. Use the
// canonical product/category types (dynamic category slugs, image fallback)
// so route components and the hook agree on one shape.
import type { CategoryKey, Product } from "@/lib/catalog.types";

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

const LEGACY: CategoryKey[] = ["social", "subscription", "vpn", "accessories", "other"];

const categoryFallback: Record<string, string> = {
  social: "from-pink-500 to-rose-600",
  subscription: "from-sky-500 to-indigo-700",
  vpn: "from-blue-700 to-indigo-900",
  accessories: "from-amber-500 to-orange-700",
  other: "from-slate-600 to-zinc-900",
};

const defaultRules = [
  "Always provide the correct link / ID / username when ordering.",
  "Refunds are not available for orders placed with wrong information.",
  "Support is available on WhatsApp for any order issue.",
];

/**
 * Category key = the DB category slug so the storefront mirrors whatever the
 * admin creates (FF TOP-UP, GAMES TOP-UP, …) instead of 5 hardcoded groups.
 */
function normalizeCategory(row: DbProduct): string {
  return (row.category_key || row.categories?.slug || row.categories?.name || "other")
    .toString()
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");
}

function normalizeSlug(row: DbProduct) {
  const direct = row.slug?.trim();
  if (direct) return direct;
  return row.id;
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

  // Apply the admin-set percentage on top of the stored package prices and
  // keep the pre-discount figure so the site can show the saving.
  const pct = Number(row.discount_percent ?? 0) || 0;
  if (pct <= 0) return adjusted;
  return adjusted.map((p) => ({
    label: p.label,
    price: priceWithDiscount(p.price, pct),
    originalPrice: p.price,
  }));
}

function normalizeRules(row: DbProduct) {
  if (Array.isArray(row.rules) && row.rules.length) return row.rules.map(String);
  return defaultRules;
}

function mapDbProduct(row: DbProduct): Product {
  const category = normalizeCategory(row) as CategoryKey;
  return {
    slug: normalizeSlug(row),
    name: row.name,
    category,
    icon: row.icon?.trim() || "🛍️",
    image: row.image?.trim() || undefined,
    gradient: row.gradient?.trim() || categoryFallback[category] || "from-slate-600 to-zinc-900",
    packages: normalizePackages(row),
    stock: row.stock == null ? null : Number(row.stock),
    discountPercent: Number(row.discount_percent ?? 0) || 0,
    inputLabel: row.input_label?.trim() || "Account / Link / ID",
    inputPlaceholder: row.input_placeholder?.trim() || "Enter account, link or ID",
    inputFields: normalizeProductFields(row.input_fields),
    rules: normalizeRules(row),
    description: row.description?.trim() || undefined,
    deliveryTime: row.delivery_time?.trim() || "1–6 hours",
    videoUrl: row.video_url?.trim() || undefined,
    externalUrl: row.external_url?.trim() || undefined,
    // The DB stores the bucket URL; keep the original as a fallback in case
    // the bucket copy is missing.
    imageFallback: row.image?.trim() || undefined,
  };
}

async function fetchDbProducts() {
  const { data, error } = await supabase
    .from("products")
    .select(
      "id,name,slug,category_key,icon,image,gradient,packages,price,stock,discount_percent,input_label,input_placeholder,input_fields,rules,description,delivery_time,video_url,external_url,status,categories(slug,name)",
    )
    .eq("status", "active")
    // Archived products stay in the database but must never reach the shop.
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    // M-13 — ধীর সংযোগে স্পিনার চিরতরে নয়: ৮s-এ ফেল করে এরর স্টেটে যায়।
    .abortSignal(AbortSignal.timeout(8000));
  if (error) throw error;
  return (data ?? []).map(mapDbProduct);
}

async function fetchDbCategories() {
  type DbCategory = {
    slug: string | null;
    name: string | null;
    subtitle: string | null;
  };
  const { data, error } = await supabase
    .from("categories")
    .select("slug,name,subtitle,sort_order,status")
    .eq("status", "active")
    .is("deleted_at", null)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .abortSignal(AbortSignal.timeout(8000));
  if (error) throw error;
  return (data ?? [])
    .filter((c: DbCategory) => c.slug)
    .map((c: DbCategory) => ({
      key: String(c.slug),
      title: String(c.name ?? c.slug),
      subtitle: c.subtitle ?? undefined,
    }));
}

export function useLiveCatalog() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["live-catalog-products"],
    queryFn: fetchDbProducts,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
  const catQuery = useQuery({
    queryKey: ["live-catalog-categories"],
    queryFn: fetchDbCategories,
    staleTime: 15_000,
  });

  useEffect(() => {
    const channel = supabase
      .channel(`live-catalog-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "products" }, () => {
        queryClient.invalidateQueries({ queryKey: ["live-catalog-products"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "categories" }, () => {
        queryClient.invalidateQueries({ queryKey: ["live-catalog-categories"] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const liveProducts = query.data ?? [];
  const products = liveProducts.length ? liveProducts : [];
  const liveMode = liveProducts.length > 0;
  const liveCategories = (catQuery.data ?? []).filter((c) =>
    products.some((p) => p.category === c.key),
  );
  const categories = liveCategories.length
    ? liveCategories
    : [];

  return useMemo(
    () => ({
      products,
      categories,
      liveMode,
      isLoading: query.isLoading,
      isError: query.isError,
      error: query.error,
      refetch: query.refetch,
      getProduct: (slug: string) => products.find((p) => p.slug === slug),
      getByCategory: (key: string) => products.filter((p) => p.category === key),
    }),
    [products, categories, liveMode, query.isLoading, query.isError, query.error, query.refetch],
  );
}
