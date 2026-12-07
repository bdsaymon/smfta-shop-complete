// Shared user-side (shop) components — v4 rebuild.
// Same visual language as the admin v3 panel: teal accent, solid white
// cards, dot status pills. All data comes from the live catalog / DB;
// nothing here invents products, prices or offers.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  BadgePercent,
  Check,
  Copy,
  Headphones,
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  Zap,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { Product } from "@/lib/catalog";
import { cn } from "@/lib/utils";

/* ————————— Price: current price + struck-through original + discount ————————— */
export function PriceBlock({
  product,
  symbol,
  size = "md",
}: {
  product: Product;
  symbol: string;
  size?: "md" | "lg";
}) {
  const prices = product.packages
    .map((p) => Number(p.price) || 0)
    .filter((p) => p > 0);
  const originals = product.packages
    .map((p) => Number(p.originalPrice) || 0)
    .filter((p) => p > 0);
  const from = prices.length ? Math.min(...prices) : 0;
  const original = originals.length ? Math.min(...originals) : 0;
  const pct = product.discountPercent ?? 0;
  return (
    <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
      <span
        className={cn(
          "font-black tracking-tight text-[#ED1C24]",
          size === "lg" ? "text-2xl" : "text-[15px]",
        )}
      >
        ৳{from.toLocaleString("en-IN")}
      </span>
      {original > from && (
        <span className="text-xs font-semibold text-muted-foreground line-through">
          ৳{original.toLocaleString("en-IN")}
        </span>
      )}
      {pct > 0 && (
        <span className="rounded-full bg-rose-500/10 px-1.5 py-px text-[10px] font-bold text-rose-600 ring-1 ring-inset ring-rose-500/20">
          −{pct}%
        </span>
      )}
      <span className="sr-only">
        {symbol} {from}
      </span>
    </div>
  );
}

/* ————————— Stock badge ————————— */
export function StockBadge({ stock }: { stock?: number | null }) {
  if (stock == null) return null;
  if (stock <= 0)
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-600 ring-1 ring-inset ring-rose-500/20">
        স্টক শেষ
      </span>
    );
  if (stock <= 5)
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-inset ring-amber-500/25">
        মাত্র {stock}টি বাকি
      </span>
    );
  return null;
}

/* ————————— Section header: centred, bold, UPPERCASE ————————— */
export function ShopSectionHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="site-page-in mb-6 text-center">
      {eyebrow && (
        <div className="mb-1 flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#ED1C24]">
          <Sparkles className="h-3.5 w-3.5" /> {eyebrow}
        </div>
      )}
      <h2 className="text-xl font-black uppercase tracking-wide text-[#111827] sm:text-2xl">
        {title}
      </h2>
      {subtitle && <p className="mt-1 text-sm text-[#6B7280]">{subtitle}</p>}
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

/* ————————— Trust strip ————————— */
const TRUST = [
  { icon: Zap, title: "দ্রুত ডেলিভারি", sub: "১–৬ ঘণ্টায়" },
  { icon: ShieldCheck, title: "নিরাপদ পেমেন্ট", sub: "bKash / Nagad" },
  { icon: Headphones, title: "২৪/৭ সাপোর্ট", sub: "WhatsApp ও Telegram" },
  { icon: Package, title: "আসল সার্ভিস", sub: "ভেরিফায়েড সাপ্লায়ার" },
];
export function TrustStrip({ className = "" }: { className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-2.5 lg:grid-cols-4", className)}>
      {TRUST.map((t) => (
        <div
          key={t.title}
          className="shop-lift flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ED1C24]/10 text-red-700 dark:bg-red-500/15 dark:text-red-300">
            <t.icon className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold">{t.title}</span>
            <span className="block truncate text-xs text-muted-foreground">{t.sub}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/* ————————— Active offers + coupons (real DB data) ————————— */
export type ShopOffer = {
  id: string;
  title: string;
  discount: string;
  type: string;
  expires: string | null;
};
export type ShopCoupon = {
  code: string;
  description: string | null;
  discount_type: string;
  discount_value: number;
  min_order_amount: number | null;
  starts_at: string | null;
  expires_at: string | null;
};

export function useActiveOffers() {
  const [offers, setOffers] = useState<ShopOffer[]>([]);
  const [coupons, setCoupons] = useState<ShopCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      const now = new Date();
      let oRes: { data: unknown; error: { message: string } | null };
      let cRes: { data: unknown; error: { message: string } | null };
      try {
        [oRes, cRes] = await Promise.all([
          (supabase as any)
            .from("offers")
            .select("id,title,discount,type,expires")
            .eq("status", "active")
            .order("created_at", { ascending: false })
            .limit(20)
            // M-13 — ৮s-এ ফেল: অফার না পেলে এরর স্টেট দেখায়।
            .abortSignal(AbortSignal.timeout(8000)),
          (supabase as any)
            .from("coupons")
            .select("code,description,discount_type,discount_value,min_order_amount,starts_at,expires_at")
            .eq("is_active", true)
            .order("created_at", { ascending: false })
            .limit(20)
            .abortSignal(AbortSignal.timeout(8000)),
        ]);
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "অফার লোড করা যায়নি।");
        setLoading(false);
        return;
      }
      if (cancelled) return;
      if (oRes.error && cRes.error) {
        setError(oRes.error.message || cRes.error.message);
      }
      const liveOffers = ((oRes.data ?? []) as ShopOffer[]).filter(
        (o) => !o.expires || new Date(o.expires) >= now,
      );
      const liveCoupons = ((cRes.data ?? []) as ShopCoupon[]).filter((c) => {
        if (c.starts_at && new Date(c.starts_at) > now) return false;
        if (c.expires_at && new Date(c.expires_at) < now) return false;
        return true;
      });
      setOffers(liveOffers);
      setCoupons(liveCoupons);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return { offers, coupons, loading, error };
}

export function couponDiscountLabel(c: ShopCoupon): string {
  return c.discount_type === "percent"
    ? `${c.discount_value}% ছাড়`
    : `৳${c.discount_value} ছাড়`;
}

export function OfferCard({
  offer,
  coupon,
}: {
  offer?: ShopOffer;
  coupon?: ShopCoupon;
}) {
  const [copied, setCopied] = useState(false);
  const copy = (code: string) => {
    navigator.clipboard
      .writeText(code)
      .then(() => {
        setCopied(true);
        toast.success(`কোড কপি হয়েছে: ${code}`);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => toast.error("কপি করা যায়নি"));
  };

  if (coupon) {
    return (
      <div className="shop-lift relative overflow-hidden rounded-2xl border border-[#ED1C24]/25 bg-gradient-to-br from-[#ED1C24]/10 via-card to-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
        <div className="flex items-start justify-between gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#ED1C24] text-white shadow-sm">
            <BadgePercent className="h-5 w-5" />
          </span>
          <span className="rounded-full bg-[#ED1C24]/10 px-2.5 py-1 text-[11px] font-bold text-red-700 ring-1 ring-inset ring-[#ED1C24]/20 dark:text-red-300">
            {couponDiscountLabel(coupon)}
          </span>
        </div>
        <div className="mt-3 font-mono text-xl font-black tracking-wider">{coupon.code}</div>
        {coupon.description && (
          <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
            {coupon.description}
          </p>
        )}
        <div className="mt-3 space-y-0.5 text-xs text-muted-foreground">
          {coupon.min_order_amount ? (
            <p>ন্যূনতম অর্ডার: ৳{Number(coupon.min_order_amount).toLocaleString("en-IN")}</p>
          ) : null}
          {coupon.expires_at ? (
            <p>
              মেয়াদ: {new Date(coupon.expires_at).toLocaleDateString("bn-BD")} পর্যন্ত
            </p>
          ) : (
            <p>মেয়াদ: সীমাহীন</p>
          )}
        </div>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => copy(coupon.code)}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#ED1C24] text-sm font-bold text-white shadow-sm transition hover:bg-red-700 active:scale-[0.98]"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "কপি হয়েছে" : "কোড কপি করুন"}
          </button>
          <Link
            to="/shop"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-bold transition hover:bg-muted active:scale-[0.98]"
          >
            <ShoppingBag className="h-4 w-4" /> কিনুন
          </Link>
        </div>
      </div>
    );
  }

  if (offer) {
    return (
      <div className="shop-lift relative overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
        <div className="flex items-start justify-between gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-500/15 text-amber-600">
            <Truck className="h-5 w-5" />
          </span>
          <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-700 ring-1 ring-inset ring-amber-500/25">
            {offer.type === "percent"
              ? `${offer.discount}%`
              : offer.type === "flat"
                ? `৳${offer.discount}`
                : offer.discount}
          </span>
        </div>
        <div className="mt-3 text-base font-black leading-snug">{offer.title}</div>
        <p className="mt-1 text-xs text-muted-foreground">
          {offer.expires
            ? `মেয়াদ: ${new Date(offer.expires).toLocaleDateString("bn-BD")} পর্যন্ত`
            : "সীমিত সময়ের অফার"}
        </p>
        <Link
          to="/shop"
          className="mt-4 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#ED1C24] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 active:scale-[0.98]"
        >
          <ShoppingBag className="h-4 w-4" /> অফারটি দেখুন
        </Link>
      </div>
    );
  }
  return null;
}
