import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import { ProductCard } from "@/components/site/ProductCard";
import { AEmpty, ASelect } from "@/components/admin/controls";
import { ShopSectionHeader } from "@/components/site/shop-ui";
import { CatalogError, CatalogSkeleton } from "@/components/site/CatalogState";
import { Search, Store } from "lucide-react";
import { siteUrl } from "@/lib/site-url";

// v4 — দোকান: সব প্রোডাক্ট এক জায়গায়, ক্যাটাগরি + সর্ট + সার্চ ফিল্টার।
export const Route = createFileRoute("/shop")({
  head: () => ({
    meta: [
      { title: "দোকান — MSFTA SHOP" },
      {
        name: "description",
        content: "MSFTA SHOP-এর সব প্রোডাক্ট — গেম টপ-আপ, সাবস্ক্রিপশন, VPN ও ডিজিটাল সার্ভিস।",
      },
      { property: "og:title", content: "দোকান — MSFTA SHOP" },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/shop") },
    ],
    links: [{ rel: "canonical", href: siteUrl("/shop") }],
  }),
  component: ShopPage,
});

type SortKey = "popular" | "price-asc" | "price-desc" | "name";

function minPrice(p: { packages: { price: number }[] }): number {
  const prices = p.packages.map((x) => Number(x.price) || 0).filter((x) => x > 0);
  return prices.length ? Math.min(...prices) : 0;
}

function ShopPage() {
  const { products, categories, isLoading, isError, refetch } = useLiveCatalog();
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [sort, setSort] = useState<SortKey>("popular");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = products.filter((p) => {
      if (cat !== "all" && p.category !== cat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
    const sorted = [...list];
    if (sort === "price-asc") sorted.sort((a, b) => minPrice(a) - minPrice(b));
    else if (sort === "price-desc") sorted.sort((a, b) => minPrice(b) - minPrice(a));
    else if (sort === "name") sorted.sort((a, b) => a.name.localeCompare(b.name));
    return sorted;
  }, [products, query, cat, sort]);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pb-28 pt-6">
      <ShopSectionHeader
        eyebrow="দোকান"
        title="সব প্রোডাক্ট"
        subtitle={
          products.length > 0
            ? `${filtered.length}টি প্রোডাক্ট পাওয়া গেছে`
            : "অ্যাডমিন প্রোডাক্ট যোগ করলে এখানে দেখা যাবে"
        }
      />

      {/* Filters */}
      <div className="mb-5 flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-3.5 shadow-[0_1px_2px_rgb(15_23_42/0.04)] sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="প্রোডাক্ট খুঁজুন…"
            aria-label="প্রোডাক্ট খুঁজুন"
            className="h-10 w-full rounded-lg border border-border bg-background pe-3 ps-9 text-sm font-medium outline-none placeholder:text-muted-foreground focus:border-[#ED1C24]/60 focus:ring-2 focus:ring-[#ED1C24]/25"
          />
        </div>
        <div className="flex gap-2.5">
          <div className="w-44">
            <ASelect
              value={cat}
              onChange={setCat}
              placeholder="সব ক্যাটাগরি"
              options={[
                { value: "all", label: "সব ক্যাটাগরি" },
                ...categories.map((c) => ({ value: c.key, label: c.title })),
              ]}
            />
          </div>
          <div className="w-44">
            <ASelect
              value={sort}
              onChange={(v) => setSort(v as SortKey)}
              options={[
                { value: "popular", label: "জনপ্রিয়তা" },
                { value: "price-asc", label: "দাম: কম থেকে বেশি" },
                { value: "price-desc", label: "দাম: বেশি থেকে কম" },
                { value: "name", label: "নাম (A–Z)" },
              ]}
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <CatalogSkeleton rows={2} />
      ) : isError ? (
        <CatalogError onRetry={() => void refetch()} />
      ) : products.length === 0 ? (
        <AEmpty
          title="এখনো কোনো প্রোডাক্ট প্রকাশ করা হয়নি"
          description="অ্যাডমিন প্রোডাক্ট যোগ করলে এখানে দেখা যাবে।"
        />
      ) : filtered.length === 0 ? (
        <AEmpty
          title="কিছু পাওয়া যায়নি"
          description="অন্য ক্যাটাগরি বা অন্য কিছু লিখে দেখুন।"
          action={
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCat("all");
              }}
              className="inline-flex h-9 items-center rounded-lg bg-[#ED1C24] px-4 text-sm font-bold text-white hover:bg-red-700"
            >
              ফিল্টার পরিষ্কার করুন
            </button>
          }
        />
      ) : (
        <div className="grid auto-rows-fr grid-cols-3 gap-2.5 sm:grid-cols-5 sm:gap-4 lg:grid-cols-7">
          {filtered.map((p) => (
            <ProductCard key={p.slug} product={p} />
          ))}
        </div>
      )}

      {products.length === 0 && !isLoading && !isError && (
        <p className="mt-6 flex items-center justify-center gap-2 text-center text-sm text-muted-foreground">
          <Store className="h-4 w-4" /> নতুন প্রোডাক্ট আসা মাত্র এখানে দেখা যাবে।
        </p>
      )}
    </div>
  );
}
