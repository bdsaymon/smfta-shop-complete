import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import { CategorySection } from "@/components/site/CategorySection";
import { BannerCarousel } from "@/components/site/BannerCarousel";
import { supabase } from "@/lib/db";
import { supabaseConfigError } from "@/lib/supabase-env";
import { siteUrl } from "@/lib/site-url";
import {
  CheckCircle2,
  Download,
  Info,
  Loader2,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { triggerSmftaInstall } from "@/components/site/InstallAppBar";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "SMFTA SHOP – Instant Gaming Top-Up & Gift Card Store" },
      {
        name: "description",
        content:
          "SMFTA SHOP – The largest gaming top-up & gift card store in Bangladesh. FF UID Top-Up, PUBG UC, Subscriptions, Gift Cards & Special Offers.",
      },
      { property: "og:title", content: "SMFTA SHOP – Instant Gaming Top-Up & Gift Card Store" },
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

const SAMPLE_LIVE_ORDERS: Array<{
  id: string;
  name: string;
  item: string;
  price: number;
  status: string;
}> = [
  { id: "js-1", name: "Sabbir H.", item: "115 Diamond (FF UID TOP UP)", price: 79, status: "COMPLETED" },
  { id: "js-2", name: "Tanvir A.", item: "Weekly Membership", price: 158, status: "COMPLETED" },
  { id: "js-3", name: "Rafiul I.", item: "240 Diamond (FF UID TOP UP)", price: 158, status: "COMPLETED" },
  { id: "js-4", name: "Mehedi R.", item: "50 Diamond (FF UID TOP UP)", price: 36, status: "COMPLETED" },
  { id: "js-5", name: "Naimul K.", item: "UniPin Voucher 115 Diamond", price: 78, status: "COMPLETED" },
];

function RecentOrdersSection() {
  const { user, loading: authLoading } = useAuth();
  const [orders, setOrders] = useState<LatestOrder[] | null>(() => null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user?.id) {
      setOrders([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await (supabase as any)
        .from("orders")
        .select("id,product_name,payment_method,price,status,created_at,user_id")
        .order("created_at", { ascending: false })
        .limit(6);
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
  }, [authLoading, user?.id, refreshTick]);

  const displayList =
    orders && orders.length > 0
      ? orders.map((o) => ({
          id: o.id,
          name: names[o.user_id ?? ""] ?? "SMFTA SHOP User",
          item: o.product_name,
          price: Number(o.price ?? 0),
          status: (o.status || "COMPLETED").toUpperCase(),
        }))
      : SAMPLE_LIVE_ORDERS;

  return (
    <section className="mx-auto mt-6 w-full max-w-[1200px] px-3 sm:mt-8 sm:px-4">
      <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xs">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-black text-[#1E1B4B] sm:text-base">Recent Orders</h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              Live
            </span>
          </div>
          <button
            type="button"
            onClick={() => setRefreshTick((v) => v + 1)}
            aria-label="Refresh recent orders"
            className="grid h-7 w-7 place-items-center rounded-lg border border-[#E5E7EB] text-[#4B5563] transition hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        {orders === null && user?.id ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#6B7280]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading recent orders…
          </div>
        ) : (
          <div className="divide-y divide-[#F3F4F6]">
            {displayList.map((row) => (
              <div
                key={row.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs sm:py-3 sm:text-sm"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                  <div className="min-w-0">
                    <span className="font-bold text-[#1E1B4B]">{row.name}</span>{" "}
                    <span className="text-[#6B7280]">—</span>{" "}
                    <span className="truncate font-medium text-[#374151]">{row.item}</span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-extrabold text-[#1E1B4B]">BDT {row.price}</span>
                  <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-black text-emerald-700">
                    {row.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function HomePage() {
  const { categories, getByCategory } = useLiveCatalog();
  const [noticeOpen, setNoticeOpen] = useState(true);

  return (
    <div className="pb-16 sm:pb-24">
      {supabaseConfigError && (
        <div className="mx-auto mt-3 max-w-[1200px] px-3 sm:px-4">
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
            {supabaseConfigError}
          </div>
        </div>
      )}

      {/* Top SMFTA SHOP Notice Strip right above the Banner Carousel */}
      {noticeOpen && (
        <div className="mx-auto w-full max-w-[1200px] px-3 pt-2.5 sm:px-4 sm:pt-3">
          <div className="relative flex items-start gap-2 rounded-xl border border-indigo-200/80 bg-gradient-to-r from-[#EEF2FF] via-white to-[#EEF2FF] px-3 py-2 text-[11px] leading-snug text-[#1E1B4B] shadow-2xs sm:items-center sm:px-4 sm:py-2.5 sm:text-xs">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#1E1B4B] px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
              <Info className="h-3 w-3" /> NOTICE
            </span>
            <p className="min-w-0 flex-1 pr-5 font-semibold text-[#1E1B4B]">
              মা-বাবা বা ফ্যামিলির কারো ফোন থেকে টাকা চুরি করে কেউ টপআপ করবেন না! ধরা পরলে কিন্তু
              টাকা কিংবা ডায়মন্ড কোনোটাই পাবেন না, এবং নাম্বার ব্লক করে দেওয়া হবে!
            </p>
            <button
              type="button"
              onClick={() => setNoticeOpen(false)}
              aria-label="Close notice"
              className="absolute end-2 top-2 rounded-full p-0.5 text-[#6B7280] transition hover:bg-slate-200/70 hover:text-[#1E1B4B] sm:top-1/2 sm:-translate-y-1/2"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Top 4-slide SMFTA SHOP Banner Carousel */}
      <BannerCarousel />

      {/* All 7 SMFTA SHOP category sections */}
      <div className="mt-2 sm:mt-4">
        {categories.map((cat) => (
          <CategorySection
            key={cat.key}
            title={cat.title}
            subtitle={cat.subtitle}
            products={getByCategory(cat.key)}
          />
        ))}
      </div>

      {/* Recent Orders (Last Order) live feed */}
      <RecentOrdersSection />

      {/* Download Mobile App + Join Telegram CTA row positioned directly below Recent Orders */}
      <section className="mx-auto mt-5 w-full max-w-[1200px] px-3 sm:mt-6 sm:px-4">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4">
          <button
            type="button"
            onClick={() => triggerSmftaInstall()}
            data-testid="home-download-app-btn"
            className="flex items-center justify-center gap-2.5 rounded-xl bg-[#1E1B4B] px-4 py-3 text-xs font-black text-white shadow-sm transition hover:bg-[#312E81] active:scale-[0.99] sm:text-sm"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>Download Our Mobile App</span>
          </button>
          <a
            href="https://t.me/+MJCW4jVRpwgwNjBl"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs font-bold text-[#0369A1] shadow-2xs transition hover:bg-sky-100/70 sm:text-sm"
          >
            <span className="truncate font-semibold text-[#1E1B4B]">
              Giveaway &amp; Offer Update
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-black text-white">
              <Send className="h-3.5 w-3.5" /> Join Telegram
            </span>
          </a>
        </div>
      </section>

      {/* SMFTA SHOP wide promotional banner */}
      <section className="mx-auto mt-5 w-full max-w-[1200px] px-3 sm:mt-6 sm:px-4">
        <Link
          to="/offers"
          className="relative flex items-center justify-between overflow-hidden rounded-2xl bg-gradient-to-r from-[#1E1B4B] via-[#312E81] to-[#4F46E5] px-5 py-4 text-white shadow-md transition hover:opacity-95 sm:px-8 sm:py-6"
        >
          <div>
            <span className="inline-block rounded-md bg-amber-400 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#1E1B4B]">
              OFFICIAL TOURNAMENT &amp; OFFERS
            </span>
            <div className="mt-1 text-lg font-black tracking-wide sm:text-2xl">
              SMFTA SHOP • SPECIAL OFFERS
            </div>
            <p className="mt-0.5 text-xs text-indigo-100 sm:text-sm">
              কম দামে ফ্রি ফায়ার ডায়মন্ড, ইউপি ভাউচার এবং স্পেশাল অফার কিনুন
            </p>
          </div>
          <span className="hidden shrink-0 rounded-xl bg-white px-4 py-2 text-xs font-black uppercase tracking-wider text-[#1E1B4B] shadow sm:inline-block">
            অফার দেখুন →
          </span>
        </Link>
      </section>
    </div>
  );
}
