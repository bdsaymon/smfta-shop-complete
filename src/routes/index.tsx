import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import { ProductCard } from "@/components/site/ProductCard";
import { supabase } from "@/integrations/supabase/client";
import { supabaseConfigError } from "@/lib/supabase-env";
import { siteUrl } from "@/lib/site-url";
import { useSocialLinks } from "@/hooks/use-social-links";
import { useSupportWhatsapp } from "@/lib/price";
import {
  ArrowRight,
  BadgePercent,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MessageCircle,
  Package,
  Sparkles,
} from "lucide-react";
import { FF_BANNER_WIDE } from "@/components/site/product-art";
import { CatalogError, CatalogSkeleton } from "@/components/site/CatalogState";
import { BannerCarousel } from "@/components/site/BannerCarousel";

// v7 (logged-in spec) — reference-style home: two-slide hero carousel
// (purple Messenger banner / gaming video thumbnail) → 3-card row
// (WhatsApp / Messenger / diamond-giveaway promo) → FREE FIRE (7 in a row
// on desktop) → LIKE - FOLLOW - SUBSCRIBE (torn-paper art + green pill) →
// Latest Orders (wide white rows, real orders only) → footer.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "SMFTA SHOP — অনলাইন টপ-আপ ও ডিজিটাল সার্ভিস" },
      {
        name: "description",
        content: "SMFTA SHOP — গেম টপ-আপ, সাবস্ক্রিপশন, VPN ও ডিজিটাল সার্ভিস। লগইন করে অর্ডার করুন।",
      },
      { property: "og:title", content: "SMFTA SHOP — অনলাইন টপ-আপ ও ডিজিটাল সার্ভিস" },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/") },
    ],
    links: [{ rel: "canonical", href: siteUrl("/") }],
  }),
  component: HomePage,
});

type LatestOrder = {
  id: string;
  product_name: string;
  payment_method: string;
  price: number;
  status: string;
  created_at: string;
  user_id: string | null;
};

function statusPill(status: string) {
  const s = status.toLowerCase();
  if (s === "completed" || s === "delivered" || s === "complete")
    return { label: "COMPLETED", cls: "bg-[#22C55E] text-white" };
  if (s === "running")
    return { label: "RUNNING", cls: "bg-[#3B82F6] text-white" };
  if (s === "processing" || s === "pending")
    return { label: "PROCESSING", cls: "bg-[#6B7280] text-white" };
  if (s === "cancelled" || s === "failed" || s === "refunded")
    return { label: s.toUpperCase(), cls: "bg-[#6B7280] text-white" };
  return { label: s.toUpperCase(), cls: "bg-[#F3F4F6] text-[#374151]" };
}

function initialsOf(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean).slice(0, 2);
  if (parts.length === 0) return "•";
  return parts.map((w) => w[0]!.toUpperCase()).join("");
}

function LatestOrders() {
  const [orders, setOrders] = useState<LatestOrder[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await (supabase as any)
        .from("orders")
        .select("id,product_name,payment_method,price,status,created_at,user_id")
        .order("created_at", { ascending: false })
        .limit(8);
      if (cancelled) return;
      if (error) {
        setOrders([]);
        return;
      }
      const rows = (data ?? []) as LatestOrder[];
      setOrders(rows);
      const ids = [...new Set(rows.map((r) => r.user_id).filter(Boolean))] as string[];
      if (ids.length > 0) {
        const { data: profs } = await (supabase as any)
          .from("profiles")
          .select("id,name")
          .in("id", ids);
        if (!cancelled && profs) {
          const map: Record<string, string> = {};
          for (const p of profs as { id: string; name: string | null }[]) {
            if (p.name) map[p.id] = p.name;
          }
          setNames(map);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (orders === null) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-sm text-[#6B7280]">
        <Loader2 className="h-5 w-5 animate-spin" /> অর্ডার লোড হচ্ছে…
      </div>
    );
  }
  if (orders.length === 0) {
    return (
      <div className="rounded-2xl border border-[#E5E7EB] bg-white px-4 py-10 text-center">
        <Package className="mx-auto h-8 w-8 text-[#9CA3AF]" />
        <p className="mt-3 text-sm font-bold text-[#111827]">এখনো কোনো অর্ডার হয়নি</p>
        <p className="mt-1 text-xs text-[#6B7280]">প্রথম অর্ডারটি আসা মাত্র এখানে দেখা যাবে।</p>
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      {orders.map((o) => {
        const pill = statusPill(o.status);
        const name = names[o.user_id ?? ""] ?? "SMFTA User";
        return (
          <div
            key={o.id}
            className="flex min-h-[70px] items-center gap-3 rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3 shadow-[0_1px_3px_rgb(17_24_39/0.06)]"
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#DBEAFE] text-sm font-black text-[#1E40AF]">
              {initialsOf(name)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-bold text-[#111827]">{name}</span>
              <span className="block truncate text-xs text-[#6B7280]">
                <span className="text-[#2563EB]">◆</span> {o.product_name}
              </span>
            </span>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-black tracking-wide ${pill.cls}`}
            >
              {pill.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function HomePage() {
  const { products, isLoading, isError, refetch } = useLiveCatalog();
  const socials = useSocialLinks();
  const [slide, setSlide] = useState(0);

  // Hero carousel auto-rotates between the two slides.
  useEffect(() => {
    const t = setInterval(() => setSlide((v) => (v + 1) % 2), 5000);
    return () => clearInterval(t);
  }, []);

  const messenger = socials.find((s) => {
    const p = s.platform.toLowerCase();
    return p.includes("messenger") || p.includes("facebook");
  });
  const whatsapp = socials.find((s) => {
    const p = s.platform.toLowerCase();
    return p.includes("whatsapp") || /wa\.me|api\.whatsapp\.com/i.test(s.url);
  });
  // v9.2 — WhatsApp কার্ড: social_links-এ নম্বর না থাকলে অ্যাডমিনের
  // support_whatsapp সেটিংস থেকে আসে; কোনোটাই না থাকলে /support-এ
  // যায় — হার্ডকোড নম্বর আর নেই।
  const supportWhatsapp = useSupportWhatsapp();
  const whatsappHref = (() => {
    const fromSocial = whatsapp?.url?.trim();
    if (fromSocial) return fromSocial;
    const raw = supportWhatsapp.trim();
    if (!raw) return "/support";
    if (/^https?:\/\//i.test(raw)) return raw;
    const digits = raw.replace(/[^\d]/g, "");
    return digits ? `https://wa.me/${digits}` : "/support";
  })();

  const freeFire = useMemo(
    () =>
      products.filter(
        (p) =>
          p.slug.includes("free-fire") ||
          p.slug.startsWith("freefire") ||
          p.name.toLowerCase().includes("free fire"),
      ),
    [products],
  );
  const likeFollow = useMemo(() => {
    const pick = ["youtube-premium", "netflix-subscription", "spotify-premium"];
    const found = pick
      .map((slug) => products.find((p) => p.slug === slug))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
    return found.length > 0
      ? found
      : products.filter((p) => p.category === "subscription").slice(0, 3);
  }, [products]);
  const shownSlugs = useMemo(
    () => new Set([...freeFire, ...likeFollow].map((p) => p.slug)),
    [freeFire, likeFollow],
  );
  const socialRest = useMemo(
    () => products.filter((p) => p.category === "social" && !shownSlugs.has(p.slug)),
    [products, shownSlugs],
  );

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pb-28 pt-5">
      {supabaseConfigError && (
        <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {supabaseConfigError}
        </div>
      )}

      {/* M-5 — অ্যাডমিনের স্লাইডার (sliders টেবিল) থাকলে সেটাই হিরোর উপরে
          দেখায়; না থাকলে BannerCarousel কিছু রেন্ডার করে না, আগের
          হার্ডকোড হিরোই থাকে। */}
      <BannerCarousel />

      {/* ——— v7: hero carousel, TWO slides ——— */}
      <section className="relative overflow-hidden rounded-2xl shadow-lg" aria-roledescription="carousel" aria-label="Promotions">
        {slide === 0 ? (
          <div className="relative overflow-hidden bg-gradient-to-br from-[#7C3AED] via-[#9333EA] to-[#C026D3] p-5 text-white sm:p-7">
            <div
              aria-hidden
              className="pointer-events-none absolute -end-10 -top-10 h-48 w-48 rounded-full bg-white/10 blur-2xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-16 -start-8 h-40 w-40 rounded-full bg-white/10 blur-2xl"
            />
            <div className="relative flex items-center gap-4">
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-black leading-tight sm:text-2xl">
                  অর্ডার বা পেমেন্ট নিয়ে সমস্যা হলে
                </h1>
                <p className="mt-1 text-sm leading-relaxed text-purple-100">
                  মেসেঞ্জারে যোগাযোগ করতে নিচের বাটনে ক্লিক করুন — সাপোর্ট টিম দ্রুত উত্তর দেবে।
                </p>
                <a
                  href={messenger?.url?.trim() || "/support"}
                  {...(messenger?.url?.trim()
                    ? { target: "_blank", rel: "noreferrer" }
                    : {})}
                  className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-yellow-400 px-5 text-sm font-black text-[#111827] shadow-md transition hover:bg-yellow-300 active:scale-[0.98]"
                >
                  CLICK HERE <ArrowRight className="h-4 w-4" />
                </a>
              </div>
              {/* Phone mock with a Messenger chat bubble */}
              <div
                aria-hidden
                className="hidden w-28 shrink-0 rotate-3 rounded-[1.4rem] border-4 border-white/90 bg-white p-2 shadow-xl sm:block"
              >
                <div className="rounded-xl bg-[#F3F4F6] p-2">
                  <div className="flex items-center gap-1.5">
                    <span className="grid h-6 w-6 place-items-center rounded-full bg-gradient-to-br from-[#6C5CE7] to-[#00B8D4]">
                      <MessageCircle className="h-3.5 w-3.5 text-white" />
                    </span>
                    <span className="h-2 w-14 rounded-full bg-[#D1D5DB]" />
                  </div>
                  <div className="mt-2 space-y-1.5">
                    <span className="block h-2 w-full rounded-full bg-[#E5E7EB]" />
                    <span className="block h-2 w-4/5 rounded-full bg-[#E5E7EB]" />
                    <span className="ms-auto block h-2 w-3/5 rounded-full bg-[#BFDBFE]" />
                    <span className="ms-auto block h-2 w-2/5 rounded-full bg-[#BFDBFE]" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <Link
            to="/topup/$slug"
            params={{ slug: "free-fire-bd" } as never}
            className="relative block h-[280px] w-full overflow-hidden sm:h-[440px]"
            aria-label="Free Fire top-up — see packs"
          >
            <img
              src={FF_BANNER_WIDE}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
            />
            <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
            <span className="absolute left-1/2 top-1/2 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[#ED1C24] shadow-2xl ring-4 ring-white/30 sm:h-20 sm:w-20">
              <svg viewBox="0 0 24 24" className="ms-1 h-7 w-7 fill-white sm:h-9 sm:w-9">
                <path d="M8 5.5v13l11-6.5z" />
              </svg>
            </span>
            <span className="absolute inset-x-0 bottom-0 p-5 sm:p-7">
              <span className="block text-xl font-black leading-tight text-white drop-shadow sm:text-3xl">
                গেম টপ-আপ এখন আরও সহজ — কয়েক সেকেন্ডেই ডেলিভারি
              </span>
              <span className="mt-1 block text-sm font-bold text-white/80">
                Free Fire ডায়মন্ড কিনুন নিরাপদে, SMFTA SHOP থেকে
              </span>
            </span>
          </Link>
        )}
        {/* Carousel controls */}
        <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-2">
          {[0, 1].map((i) => (
            <button
              key={i}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              onClick={() => setSlide(i)}
              className={`h-2 rounded-full transition-all ${
                slide === i ? "w-6 bg-white" : "w-2 bg-white/50 hover:bg-white/75"
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          aria-label="Previous slide"
          onClick={() => setSlide((v) => (v + 1) % 2)}
          className="absolute start-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/30 text-white transition hover:bg-black/50 sm:grid"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-label="Next slide"
          onClick={() => setSlide((v) => (v + 1) % 2)}
          className="absolute end-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/30 text-white transition hover:bg-black/50 sm:grid"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </section>

      {/* ——— 3-card row: WhatsApp / Messenger / diamond-giveaway promo ——— */}
      <section className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
        <a
          href={whatsappHref}
          target={whatsappHref.startsWith("http") ? "_blank" : undefined}
          rel="noreferrer"
          className="flex flex-col items-start gap-2 rounded-2xl border border-[#E5E7EB] bg-white p-3 shadow-[0_1px_3px_rgb(17_24_39/0.06)] transition hover:-translate-y-0.5 hover:border-emerald-500/50 sm:flex-row sm:items-center sm:gap-3 sm:p-4"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600 sm:h-11 sm:w-11">
            <MessageCircle className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-bold text-[#111827] sm:text-sm">WhatsApp</span>
            <span className="hidden truncate text-xs text-[#6B7280] sm:block">
              চ্যাট করুন — দ্রুত উত্তর পাবেন
            </span>
          </span>
        </a>
        <a
          href={messenger?.url?.trim() || "/support"}
          {...(messenger?.url?.trim()
            ? { target: "_blank", rel: "noreferrer" }
            : {})}
          className="flex flex-col items-start gap-2 rounded-2xl border border-[#E5E7EB] bg-white p-3 shadow-[0_1px_3px_rgb(17_24_39/0.06)] transition hover:-translate-y-0.5 hover:border-[#ED1C24]/40 sm:flex-row sm:items-center sm:gap-3 sm:p-4"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#FEF2F2] text-[#ED1C24] sm:h-11 sm:w-11">
            <MessageCircle className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-bold text-[#111827] sm:text-sm">Messenger</span>
            <span className="hidden truncate text-xs text-[#6B7280] sm:block">
              সাপোর্ট — যেকোনো সমস্যায় লিখুন
            </span>
          </span>
        </a>
        <Link
          to="/offers"
          className="flex flex-col items-start gap-2 rounded-2xl border border-[#E5E7EB] bg-white p-3 shadow-[0_1px_3px_rgb(17_24_39/0.06)] transition hover:-translate-y-0.5 hover:border-[#ED1C24]/40 sm:flex-row sm:items-center sm:gap-3 sm:p-4"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#FEF2F2] text-[#ED1C24] sm:h-11 sm:w-11">
            <Sparkles className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-bold text-[#111827] sm:text-sm">ডায়মন্ড গিভঅ্যাওয়ে</span>
            <span className="hidden truncate text-xs text-[#6B7280] sm:block">
              অফার ও গিভঅ্যাওয়ে দেখে নিন
            </span>
          </span>
        </Link>
      </section>

      {isLoading ? (
        <CatalogSkeleton rows={2} />
      ) : isError ? (
        <CatalogError onRetry={() => void refetch()} />
      ) : products.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-[#E5E7EB] bg-white px-4 py-10 text-center">
          <p className="text-sm font-bold text-[#111827]">এখনো কোনো প্রোডাক্ট প্রকাশ করা হয়নি</p>
          <p className="mt-1 text-xs text-[#6B7280]">অ্যাডমিন প্রোডাক্ট যোগ করলে এখানে দেখা যাবে।</p>
        </div>
      ) : (
        <>
          {/* ——— FREE FIRE: 7 in one row on desktop, 3 columns on mobile ——— */}
          {freeFire.length > 0 && (
            <section className="mt-10">
              <div className="mb-6 text-center">
                <h2 className="text-[28px] font-black uppercase tracking-wide text-[#111827] sm:text-4xl">
                  FREE FIRE
                </h2>
              </div>
              <div className="grid auto-rows-fr grid-cols-3 gap-2.5 sm:grid-cols-5 sm:gap-4 lg:grid-cols-7">
                {freeFire.map((p) => (
                  <ProductCard key={p.slug} product={p} />
                ))}
              </div>
            </section>
          )}

          {/* ——— LIKE - FOLLOW - SUBSCRIBE: 3 cards, torn-paper art + green pill ——— */}
          {likeFollow.length > 0 && (
            <section className="mt-10">
              <div className="mb-6 text-center">
                <h2 className="text-[28px] font-black uppercase tracking-wide text-[#111827] sm:text-4xl">
                  LIKE - FOLLOW - SUBSCRIBE
                </h2>
              </div>
              <div className="mx-auto grid max-w-[520px] auto-rows-fr grid-cols-3 gap-2.5 sm:gap-4">
                {likeFollow.map((p) => (
                  <ProductCard key={p.slug} product={p} torn badgeLabel="Premium" />
                ))}
              </div>
              {socialRest.length > 0 && (
                <div className="mt-4 grid auto-rows-fr grid-cols-3 gap-2.5 sm:grid-cols-5 sm:gap-4 lg:grid-cols-7">
                  {socialRest.map((p) => (
                    <ProductCard key={p.slug} product={p} />
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* ——— Latest Orders (real orders only) ——— */}
      <section className="mt-12">
        <div className="mb-6 text-center">
          <h2 className="text-[28px] font-black uppercase tracking-wide text-[#111827] sm:text-4xl">
            Latest Orders
          </h2>
        </div>
        <LatestOrders />
      </section>
    </div>
  );
}
