import { createFileRoute, Link } from "@tanstack/react-router";
import { BadgePercent, ShoppingBag } from "lucide-react";
import { OfferCard, ShopSectionHeader, useActiveOffers } from "@/components/site/shop-ui";
import { AEmpty } from "@/components/admin/controls";
import { Skeleton } from "@/components/ui/skeleton";
import { siteUrl } from "@/lib/site-url";

// v4 — অফার পেজ: অ্যাডমিনের চালু অফার + কুপন — আসল DB ডেটা, কপি-কোড সহ।
export const Route = createFileRoute("/offers")({
  head: () => ({
    meta: [
      { title: "অফার — MSFTA SHOP" },
      {
        name: "description",
        content: "MSFTA SHOP-এর চলমান অফার ও কুপন কোড — ছাড় নিয়ে অর্ডার করুন।",
      },
      { property: "og:title", content: "অফার — MSFTA SHOP" },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/offers") },
    ],
    links: [{ rel: "canonical", href: siteUrl("/offers") }],
  }),
  component: OffersPage,
});

function OffersPage() {
  const { offers, coupons, loading, error } = useActiveOffers();
  const empty = !loading && !error && offers.length === 0 && coupons.length === 0;

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pb-28 pt-6">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#ED1C24] via-[#DC2626] to-[#991B1B] p-6 text-white shadow-lg sm:p-8">
        <div
          aria-hidden
          className="pointer-events-none absolute -end-12 -top-12 h-48 w-48 rounded-full bg-white/10 blur-2xl"
        />
        <div className="relative">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider ring-1 ring-inset ring-white/25">
            <BadgePercent className="h-3.5 w-3.5" /> ছাড় • কুপন • অফার
          </span>
          <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
            আজকের অফার
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-red-50">
            কুপন কোড কপি করুন, অর্ডারের সময় প্রয়োগ করুন — ছাড় সরাসরি দাম থেকে কাটা যাবে।
          </p>
        </div>
      </section>

      {loading ? (
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-live="polite">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40 w-full rounded-2xl" />
          ))}
        </div>
      ) : error ? (
        <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          অফার লোড করা যায়নি: {error}
        </div>
      ) : empty ? (
        <div className="mt-6 rounded-2xl border border-border bg-card p-4">
          <AEmpty
            title="এই মুহূর্তে কোনো অফার নেই"
            description="নতুন অফার আসা মাত্র এখানে দেখা যাবে। দোকানের প্রোডাক্টগুলো দেখে নিন।"
            action={
              <Link
                to="/shop"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#ED1C24] px-4 text-sm font-bold text-white shadow-sm hover:bg-red-700"
              >
                <ShoppingBag className="h-4 w-4" /> দোকান দেখুন
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {coupons.length > 0 && (
            <section className="mt-8">
              <ShopSectionHeader
                eyebrow="কুপন কোড"
                title="কুপন"
                subtitle="অর্ডারের সময় কোডটি বসালেই ছাড় পাবেন"
              />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {coupons.map((c) => (
                  <OfferCard key={`c-${c.code}`} coupon={c} />
                ))}
              </div>
            </section>
          )}
          {offers.length > 0 && (
            <section className="mt-10">
              <ShopSectionHeader
                eyebrow="বিশেষ অফার"
                title="চলমান অফার"
                subtitle="সীমিত সময়ের জন্য প্রযোজ্য"
              />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {offers.map((o) => (
                  <OfferCard key={`o-${o.id}`} offer={o} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
