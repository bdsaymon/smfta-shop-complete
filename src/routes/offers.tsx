import { createFileRoute, Link } from "@tanstack/react-router";
import { Sparkles, Zap, ArrowRight } from "lucide-react";
import { OfferCard, ShopSectionHeader, useActiveOffers } from "@/components/site/shop-ui";
import { ProductCard } from "@/components/site/ProductCard";
import { BannerCarousel } from "@/components/site/BannerCarousel";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import { siteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/offers")({
  head: () => ({
    meta: [
      { title: "Special Offers — SMFTA SHOP" },
      {
        name: "description",
        content:
          "SMFTA SHOP Special Offers — UniPin Voucher (BDT), FF Weekly Special Offer, Free 25 Diamond, and active discount coupons.",
      },
      { property: "og:title", content: "Special Offers — SMFTA SHOP" },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/offers") },
    ],
    links: [{ rel: "canonical", href: siteUrl("/offers") }],
  }),
  component: OffersPage,
});

function OffersPage() {
  const { offers, coupons } = useActiveOffers();
  const { products, getByCategory } = useLiveCatalog();

  const specialProducts = getByCategory("special-offers");
  const featuredFfOffers = products.filter((p) =>
    ["free-fire-bd", "free-25-diamond", "free-fire-membership", "unipin-voucher", "freefire-weekly-lite"].includes(
      p.slug,
    ),
  );

  return (
    <div className="pb-20 sm:pb-28">
      {/* Top SMFTA SHOP Banner Carousel */}
      <BannerCarousel />

      <div className="mx-auto w-full max-w-[1200px] px-3 pt-4 sm:px-4 sm:pt-6">
        {/* SMFTA SHOP Special Offer Header */}
        <section className="relative overflow-hidden rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-[#1E1B4B] via-[#312E81] to-[#4F46E5] p-5 text-white shadow-md sm:p-7">
          <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-amber-300 ring-1 ring-inset ring-white/25">
                <Sparkles className="h-3.5 w-3.5" /> SMFTA SHOP SPACIAL OFFERS
              </span>
              <h1 className="mt-2 text-xl font-black tracking-tight sm:text-3xl">
                SPACIAL OFFERS &amp; TOP-UP DEALS
              </h1>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-indigo-100 sm:text-sm">
                ২ সেকেন্ডে অটোমেটিক ডেলিভারি — UniPin Voucher (BDT), FF Weekly Special Offer এবং
                সবচেয়ে কম দামে ডায়মন্ড টপ-আপ।
              </p>
            </div>
            <Link
              to="/topup/$slug"
              params={{ slug: "free-fire-bd" } as never}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-white px-4 text-xs font-black uppercase tracking-wide text-[#1E1B4B] shadow transition hover:bg-indigo-50 sm:h-11 sm:px-5 sm:text-sm"
            >
              <Zap className="h-4 w-4 fill-amber-400 text-amber-500" />
              FF UID TOP UP <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>

        {/* SPACIAL OFFERS product cards matching SMFTA SHOP */}
        <section className="mt-6 sm:mt-8">
          <div className="mb-3 text-center sm:mb-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-[#1E1B4B] sm:text-lg">
              SPACIAL OFFERS
            </h2>
          </div>
          <div className="grid auto-rows-fr grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3.5 md:grid-cols-6 lg:grid-cols-7">
            {(specialProducts.length > 0 ? specialProducts : featuredFfOffers).map((p) => (
              <ProductCard key={p.slug} product={p} eager />
            ))}
          </div>
        </section>

        {/* Direct SMFTA SHOP Offer Packages Breakdown */}
        <section className="mt-7 sm:mt-9">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-black uppercase tracking-wider text-[#1E1B4B] sm:text-lg">
              HOT RECHARGE PACKAGES (২ সেকেন্ডে টপআপ)
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {featuredFfOffers.slice(0, 4).map((prod) => (
              <div
                key={prod.slug}
                className="flex flex-col justify-between rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="text-sm font-black uppercase text-[#1E1B4B] sm:text-base">
                      {prod.name}
                    </div>
                    <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#4F46E5]">
                      <Zap className="h-3 w-3 fill-amber-400 text-amber-500" />
                      {prod.deliveryTime || "২ সেকেন্ডে টপআপ"}
                    </div>
                  </div>
                  <Link
                    to="/topup/$slug"
                    params={{ slug: prod.slug } as never}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#1E1B4B] px-3 text-xs font-bold text-white transition hover:bg-[#312E81]"
                  >
                    Order Now →
                  </Link>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {prod.packages.slice(0, 6).map((pkg: { label: string; price: number }, idx: number) => (
                    <Link
                      key={`${prod.slug}-${idx}`}
                      to="/topup/$slug"
                      params={{ slug: prod.slug } as never}
                      className="flex flex-col items-center justify-center rounded-lg border border-[#E5E7EB] bg-slate-50/70 px-2 py-2 text-center transition hover:border-[#1E1B4B] hover:bg-[#EEF2FF]/60"
                    >
                      <span className="line-clamp-1 text-[11px] font-extrabold text-[#1E1B4B] sm:text-xs">
                        {pkg.label}
                      </span>
                      <span className="text-[11px] font-bold text-[#4F46E5]">
                        BDT {pkg.price}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Active DB Coupons & Admin Offers if configured */}
        {coupons.length > 0 && (
          <section className="mt-8">
            <ShopSectionHeader
              eyebrow="কুপন কোড"
              title="অ্যাক্টিভ ডিসকাউন্ট কুপন"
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
          <section className="mt-8">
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
      </div>
    </div>
  );
}
