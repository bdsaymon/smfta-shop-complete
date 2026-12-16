import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/db";
import { normalizePackagePrices } from "@/lib/price";
import { normalizeProductFields } from "@/lib/product-fields";
import { priceWithDiscount } from "@/lib/content-protection.schema";
import type { CategoryKey, Product } from "@/lib/catalog.types";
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

const categoryFallback: Record<string, string> = {
  "ff-top-up": "from-indigo-600 to-violet-800",
  "ai-subscriptions": "from-emerald-600 to-teal-900",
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

const defaultRules = [
  "Always provide the correct link / ID / username when ordering.",
  "Refunds are not available for orders placed with wrong information.",
  "Support is available on WhatsApp for any order issue.",
];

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

  const pct = Number(row.discount_percent ?? 0) || 0;
  if (pct <= 0) return adjusted;
  return adjusted.map((p) => ({
    label: p.label,
    price: priceWithDiscount(p.price, pct),
    originalPrice: p.price,
  }));
}

function normalizeRules(row: DbProduct) {
  if (Array.isArray(row.rules) && row.rules.length) {
    return row.rules.map((r) => String(r).replace(/JineShop|JIN ESHOP|MSFTA SHOP/gi, "SMFTA SHOP"));
  }
  return defaultRules;
}

/**
 * Maps a live database product row to the storefront Product model.
 * Database fields edited in Admin ALWAYS take priority; static defaults only fill missing fields.
 */
function mapDbProduct(row: DbProduct): Product {
  const slug = normalizeSlug(row);
  const fallback = JINESHOP_PRODUCTS.find((p) => p.slug === slug);
  const category = (normalizeCategory(row) || fallback?.category || "other") as CategoryKey;
  const dbImage = row.image?.trim();
  return {
    slug,
    name: row.name?.trim()
      ? row.name.replace(/JineShop|JIN ESHOP|MSFTA SHOP/gi, "SMFTA SHOP")
      : fallback?.name || slug,
    category,
    icon: row.icon?.trim() || fallback?.icon || "🛍️",
    image: dbImage || fallback?.image || undefined,
    gradient:
      row.gradient?.trim() ||
      fallback?.gradient ||
      categoryFallback[category] ||
      "from-slate-600 to-zinc-900",
    packages: normalizePackages(row),
    stock: row.stock == null ? null : Number(row.stock),
    discountPercent: Number(row.discount_percent ?? 0) || 0,
    inputLabel: row.input_label?.trim() || fallback?.inputLabel || "আপনার ইউ আইডি দিন",
    inputPlaceholder:
      row.input_placeholder?.trim() || fallback?.inputPlaceholder || "আপনার ইউ আইডি দিন",
    inputFields: normalizeProductFields(row.input_fields),
    rules: Array.isArray(row.rules) && row.rules.length
      ? normalizeRules(row)
      : fallback?.rules || defaultRules,
    description: row.description?.trim() || fallback?.description || undefined,
    deliveryTime: row.delivery_time?.trim() || fallback?.deliveryTime || "২ সেকেন্ডে টপআপ",
    videoUrl: row.video_url?.trim() || undefined,
    externalUrl: row.external_url?.trim() || undefined,
    imageFallback: dbImage || fallback?.imageFallback || undefined,
  };
}

async function fetchDbProducts() {
  const { data, error } = await supabase
    .from("products")
    .select(
      "id,name,slug,category_key,icon,image,gradient,packages,price,stock,discount_percent,input_label,input_placeholder,input_fields,rules,description,delivery_time,video_url,external_url,status,categories(slug,name)",
    )
    .eq("status", "active")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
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
    staleTime: 3 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const catQuery = useQuery({
    queryKey: ["live-catalog-categories"],
    queryFn: fetchDbCategories,
    staleTime: 3 * 60 * 1000,
    refetchOnWindowFocus: false,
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

  // Live database is the single source of truth; static list is only an initial pre-hydration fallback.
  const products = useMemo(() => {
    if (query.isSuccess && Array.isArray(query.data)) {
      return query.data;
    }
    return JINESHOP_PRODUCTS;
  }, [query.isSuccess, query.data]);

  const categories = useMemo(() => {
    const baseCats =
      catQuery.isSuccess && Array.isArray(catQuery.data) && catQuery.data.length > 0
        ? catQuery.data
        : JINESHOP_CATEGORIES;
    return baseCats.filter((c) => products.some((p) => p.category === c.key));
  }, [catQuery.isSuccess, catQuery.data, products]);

  const liveMode = true;

  return useMemo(
    () => ({
      products,
      categories,
      liveMode,
      isLoading: false,
      isError: false,
      error: query.error,
      refetch: query.refetch,
      getProduct: (slug: string) =>
        products.find(
          (p) =>
            p.slug === slug ||
            (slug === "free-fire-bd" && p.slug === "freefire-diamond") ||
            (slug === "freefire-unipin" && p.slug === "unipin-voucher"),
        ),
      getByCategory: (key: string) => products.filter((p) => p.category === key),
    }),
    [products, categories, liveMode, query.error, query.refetch],
  );
}
