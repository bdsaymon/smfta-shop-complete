import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import { ProductCard } from "@/components/site/ProductCard";
import { AEmpty, ASelect } from "@/components/admin/controls";
import { CatalogError, CatalogSkeleton } from "@/components/site/CatalogState";
import { Search, Store } from "lucide-react";
import { siteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/shop")({
  head: () => ({
    meta: [
      { title: "টপআপ ও প্রোডাক্ট — SMFTA SHOP" },
      {
        name: "description",
        content:
          "SMFTA SHOP-এর সব প্রোডাক্ট — Free Fire TopUp, Games TopUp, Coins Recharge, Subscriptions, Gift Cards ও Premium VPN।",
      },
      { property: "og:title", content: "টপআপ ও প্রোডাক্ট — SMFTA SHOP" },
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
    <div className="mx-auto w-full max-w-[1200px] px-3 sm:px-4 pb-28 pt-5">
      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold uppercase tracking-wide text-slate-900 dark:text-white">
            ALL TOPUP &amp; PRODUCTS
          </h1>
          <p className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
            {products.length > 0
              ? `${filtered.length}টি প্রোডাক্ট পাওয়া গেছে`
              : "অ্যাডমিন প্রোডাক্ট যোগ করলে এখানে দেখা যাবে"}
          </p>
        </div>
      </div>

      {/* Category quick-select tabs */}
      <div className="mb-4 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setCat("all")}
          className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
            cat === "all"
              ? "bg-[#E11D48] text-white shadow-sm"
              : "border border-slate-200 bg-white text-slate-700 hover:border-red-200 hover:text-[#E11D48] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          }`}
        >
          সব ক্যাটাগরি ({products.length})
        </button>
        {categories.map((c) => {
          const count = products.filter((p) => p.category === c.key).length;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => setCat(c.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                cat === c.key
                  ? "bg-[#E11D48] text-white shadow-sm"
                  : "border border-slate-200 bg-white text-slate-700 hover:border-red-200 hover:text-[#E11D48] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              }`}
            >
              {c.title} ({count})
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="mb-5 flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="প্রোডাক্ট খুঁজুন… (যেমন: Free Fire, PUBG, Netflix, NordVPN)"
            aria-label="প্রোডাক্ট খুঁজুন"
            className="h-10 w-full rounded-lg border border-border bg-background pe-3 ps-9 text-sm font-medium outline-none placeholder:text-muted-foreground focus:border-[#E11D48]/60 focus:ring-2 focus:ring-[#E11D48]/25"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:flex">
          <div className="min-w-0 sm:w-44">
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
          <div className="min-w-0 sm:w-44">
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
              className="inline-flex h-9 items-center rounded-lg bg-[#E11D48] px-4 text-sm font-bold text-white hover:bg-red-700"
            >
              ফিল্টার পরিষ্কার করুন
            </button>
          }
        />
      ) : (
        <div className="grid auto-rows-fr grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3.5 md:grid-cols-6">
          {filtered.map((p, idx) => (
            <ProductCard key={p.slug} product={p} eager={idx < 12} />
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
