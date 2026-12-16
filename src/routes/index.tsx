import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import { CategorySection } from "@/components/site/CategorySection";
import { BannerCarousel } from "@/components/site/BannerCarousel";
import { supabase } from "@/lib/db";
import { supabaseConfigError } from "@/lib/supabase-env";
import { siteUrl } from "@/lib/site-url";
import { CheckCircle2, Info, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "SMFTA SHOP – Instant Gaming Top-Up, Muse AI & Digital Store" },
      {
        name: "description",
        content:
          "SMFTA SHOP – Instant Free Fire UID Top-Up, Muse AI Token Accounts, Claude Pro, Gemini AI Pro, PUBG UC, Subscriptions & Gift Cards in Bangladesh.",
      },
      { property: "og:title", content: "SMFTA SHOP – Instant Gaming Top-Up, Muse AI & Digital Store" },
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
  price: number;
  status: string;
  created_at: string;
};

function RecentOrdersSection() {
  const { user, loading: authLoading } = useAuth();
  const [orders, setOrders] = useState<LatestOrder[]>([]);

  useEffect(() => {
    if (authLoading || !user?.id) {
      setOrders([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await (supabase as any)
        .from("orders")
        .select("id,product_name,price,status,created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(4);
      if (!cancelled && !error && Array.isArray(data)) {
        setOrders(data as LatestOrder[]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user?.id]);

  if (orders.length === 0) return null;

  return (
    <section className="mx-auto mt-6 w-full max-w-[1200px] px-3 sm:mt-8 sm:px-4">
      <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white">
        <div className="flex items-center justify-between border-b border-[#F3F4F6] px-4 py-3">
          <h2 className="text-sm font-black text-[#1E1B4B] sm:text-base">
            আপনার সাম্প্রতিক অর্ডার
          </h2>
          <Link
            to="/orders"
            className="text-xs font-bold text-[#4F46E5] transition hover:underline"
          >
            সব দেখুন
          </Link>
        </div>

        <div className="divide-y divide-[#F3F4F6]">
          {orders.map((row) => (
            <div
              key={row.id}
              className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs sm:py-3 sm:text-sm"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="truncate font-semibold text-[#111827]">{row.product_name}</span>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="font-bold tabular-nums text-[#1E1B4B]">
                  ৳{Number(row.price ?? 0).toLocaleString("en-IN")}
                </span>
                <span className="text-[11px] font-bold uppercase text-emerald-700">
                  {row.status || "COMPLETED"}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HomePage() {
  const { categories, getByCategory } = useLiveCatalog();
  const [noticeOpen, setNoticeOpen] = useState(true);

  const jumpToCategory = (key: string) => {
    const el = document.getElementById(`cat-${key}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="pb-10 sm:pb-14">
      {supabaseConfigError && (
        <div className="mx-auto mt-3 max-w-[1200px] px-3 sm:px-4">
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
            {supabaseConfigError}
          </div>
        </div>
      )}

      {/* Slim, dismissible notice strip */}
      {noticeOpen && (
        <div className="mx-auto w-full max-w-[1200px] px-3 pt-2.5 sm:px-4 sm:pt-3">
          <div className="relative flex items-start gap-2.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs leading-snug text-[#374151] sm:items-center sm:px-4">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5] sm:mt-0" />
            <p className="min-w-0 flex-1 pe-6 font-medium">
              মা-বাবা বা ফ্যামিলির কারো ফোন থেকে না জানিয়ে টাকা নিয়ে টপআপ করবেন না। অভিযোগ এলে
              অর্ডার বাতিল ও নম্বর ব্লক করা হবে।
            </p>
            <button
              type="button"
              onClick={() => setNoticeOpen(false)}
              aria-label="Close notice"
              className="absolute end-2 top-1.5 rounded-lg p-1 text-[#6B7280] transition hover:bg-[#F3F4F6] hover:text-[#111827] sm:top-1/2 sm:-translate-y-1/2"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Hero Banner Carousel */}
      <BannerCarousel />

      {/* Fast Category Jump Bar */}
      {categories.length > 0 && (
        <nav
          aria-label="Quick category jump"
          className="mx-auto mt-3 w-full max-w-[1200px] px-3 sm:mt-4 sm:px-4"
        >
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {categories.map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={() => jumpToCategory(cat.key)}
                className="shrink-0 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-[#1E1B4B] transition hover:border-[#4F46E5] hover:text-[#4F46E5] sm:text-xs"
              >
                {cat.title}
              </button>
            ))}
          </div>
        </nav>
      )}

      {/* Storefront Product Categories */}
      <div className="mt-2 sm:mt-4">
        {categories.map((cat, idx) => (
          <CategorySection
            key={cat.key}
            id={`cat-${cat.key}`}
            title={cat.title}
            subtitle={cat.subtitle}
            products={getByCategory(cat.key)}
            eager={idx < 2}
          />
        ))}
      </div>

      {/* Real Recent Orders for Signed-In Users */}
      <RecentOrdersSection />
    </div>
  );
}
