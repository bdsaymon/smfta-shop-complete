import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMoney } from "@/lib/country";
import { fetchProductBySlug } from "@/lib/catalog-api";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ProductCard } from "@/components/site/ProductCard";
import {
  BrandTile,
  FF_BANNER_WIDE,
  InstantPayArt,
  bengaliRule,
  isFreeFireProduct,
  resolveProductImage,
} from "@/components/site/product-art";
import {
  PackageSelector,
  SectionHeader,
  isPackageOutOfStock,
  type SelectablePackage,
} from "@/components/site/PackageSelector";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { createUserOrder, quoteDiscountCode, type DiscountQuote } from "@/lib/orders-api";
import { toast } from "sonner";
import {
  CheckCircle2,
  ArrowLeft,
  Zap,
  Wallet,
  Star,
  Sparkles,
  Coins,
  Eye,
  Heart,
  X,
  Package,
  Hash,
  Calendar,
  Clock,
  PlayCircle,
  ShoppingBag,
} from "lucide-react";
import {
  usePriceAdjustment,
  applyAdjustment,
  formatBDT,
  useInstantExtraPercent,
  applyInstantExtra,
} from "@/lib/price";
import { firstMissingField, serializeFieldValues, type ProductField } from "@/lib/product-fields";
import { notifyOrderTelegram } from "@/lib/telegram-notify.functions";
import { getProductSeo, type ProductSeo } from "@/lib/product-seo.functions";
import { siteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/topup/$slug")({
  loader: async ({ params }) => {
    // Item 8 — দুটো ৫s লুকআপ ক্রমান্বয়ে চলত বলে worst-case ~১০s
    // হতো (fetchProductBySlug ৫s + getProductSeo ৫s)। এখন দুটোই
    // একসাথে চলে — worst-case ~৫s (দুটোরই ভেতরে ৫s টাইমআউট আছে,
    // বাইরে ৬s সেফটি রেস)। SEO লুকআপ শুধু তখনই ব্যবহৃত হয় যখন anon
    // ক্যাটালগে প্রোডাক্ট মেলেনি; প্যারালাল চালানোর দাম হিসেবে সফল
    // পথেও একটা ছোট single-row সার্ভিস-রোল লুকআপ চলে। fail-open
    // অপরিবর্তিত: কোনো লুকআপ ফেল করলে/টাইমআউট হলে null ফলব্যাক,
    // পেজ ঝোলে না।
    let dbProduct: Awaited<ReturnType<typeof fetchProductBySlug>> = null;
    let seo: ProductSeo | null = null;
    try {
      const [productRes, seoRes] = await Promise.race([
        Promise.allSettled([
          fetchProductBySlug(params.slug),
          getProductSeo({ data: { slug: params.slug } }),
        ]),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Topup load timed out")), 6000),
        ),
      ]);
      if (productRes.status === "fulfilled") dbProduct = productRes.value;
      if (!dbProduct && seoRes.status === "fulfilled") seo = seoRes.value;
    } catch {
      dbProduct = null;
      seo = null;
    }
    return { product: dbProduct, seo, slug: params.slug };
  },
  head: ({ loaderData }) => {
    const p = loaderData?.product;
    const seo = loaderData?.seo ?? null;
    const url = siteUrl(`/topup/${loaderData?.slug ?? ""}`);
    if (!p && seo) {
      const title = `${seo.name} — MSFTA SHOP`;
      const description = (
        seo.description ||
        `Buy ${seo.name} at MSFTA SHOP. Instant automated delivery, secure wallet or instant payment and 24/7 order support.`
      ).slice(0, 158);
      return {
        meta: [
          { title },
          { name: "description", content: description },
          { property: "og:title", content: title },
          { property: "og:description", content: description },
          { property: "og:type", content: "product" },
          { property: "og:url", content: url },
          { name: "twitter:card", content: "summary" },
          ...(seo.image?.startsWith("https://")
            ? [
                { property: "og:image", content: seo.image },
                { name: "twitter:image", content: seo.image },
              ]
            : []),
        ],
        links: [{ rel: "canonical", href: url }],
        scripts: [
          {
            type: "application/ld+json",
            children: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Product",
              name: seo.name,
              description,
              url,
              ...(seo.image ? { image: [seo.image] } : {}),
              brand: { "@type": "Brand", name: "MSFTA SHOP" },
              offers: {
                "@type": "Offer",
                priceCurrency: "BDT",
                price: seo.price != null ? String(seo.price) : "",
                availability: "https://schema.org/InStock",
                url,
              },
            }),
          },
        ],
      };
    }
    if (!p) {
      return {
        meta: [
          { title: "Product — MSFTA SHOP Top-Up" },
          {
            name: "description",
            content:
              "Order digital top-ups, subscriptions and social services on MSFTA SHOP with instant delivery and secure payment.",
          },
          { property: "og:url", content: url },
        ],
        links: [{ rel: "canonical", href: url }],
      };
    }
    const title = `${p.name} — MSFTA SHOP Top-Up`;
    const description =
      `Buy ${p.name} at MSFTA SHOP. Instant automated delivery, secure wallet or instant payment, best price in Bangladesh and 24/7 order support.`.slice(
        0,
        158,
      );
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "product" },
        { property: "og:url", content: url },
         { name: "twitter:card", content: "summary_large_image" },
         ...(p.image
           ? [
               {
                 property: "og:image",
                 content: p.image.startsWith("http") ? p.image : siteUrl(p.image),
               },
               {
                 name: "twitter:image",
                 content: p.image.startsWith("http") ? p.image : siteUrl(p.image),
               },
             ]
           : []),
       ],
       links: [{ rel: "canonical", href: url }],
       scripts: [
         {
           type: "application/ld+json",
           children: JSON.stringify({
             "@context": "https://schema.org",
             "@type": "Product",
             name: p.name,
             description,
             url,
             ...(p.image
               ? { image: [p.image.startsWith("http") ? p.image : siteUrl(p.image)] }
               : {}),
             brand: { "@type": "Brand", name: "MSFTA SHOP" },
             offers: {
               "@type": "Offer",
               priceCurrency: "BDT",
               price: String(p.packages?.[0]?.price ?? ""),
               availability: "https://schema.org/InStock",
               url,
             },
           }),
         },
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: siteUrl("/") },
              {
                "@type": "ListItem",
                position: 2,
                name: p.category,
                item: siteUrl(`/category/${p.category}`),
              },
              { "@type": "ListItem", position: 3, name: p.name, item: url },
            ],
          }),
        },
      ],
    };
  },
  component: TopupPage,
});

function TopupPage() {
  const { product: loaderProduct, seo, slug } = Route.useLoaderData();
  const { getProduct: getLiveProduct, products: liveProducts, isLoading } = useLiveCatalog();
  const product = getLiveProduct(slug) ?? loaderProduct;
  const { user } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const money = useMoney();
  const instantExtraPct = useInstantExtraPercent();

  const [pkgIdx, setPkgIdx] = useState(0);
  const [link, setLink] = useState("");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [payMethod, setPayMethod] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  // I5: coupon code — same server-validated quote as the payment page.
  // v9.3: a percent-type redeem code is accepted in the same box
  // (quoteDiscountCode tries coupon first, then redeem).
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<DiscountQuote | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  // M-6 — Step 2 UID check: no player-name lookup exists in the codebase,
  // so the button only confirms the entered value (format check) and echoes
  // it back. The UI says exactly that — never "UID যাচাই হয়েছে".
  const [checkedUid, setCheckedUid] = useState<string | null>(null);
  // v5 — Step 3 wallet card shows the real profiles.balance.
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  // v7 — banner artwork: wide FF art for free-fire-bd, otherwise the
  // product's own local art; the bucket image is
  // used only when no local art exists for the slug.
  const bannerSrc =
    product?.slug === "free-fire-bd"
      ? FF_BANNER_WIDE
      : resolveProductImage(product ?? ({} as never));
  const isFF = product ? isFreeFireProduct(product) : false;
  const thumbSrc = resolveProductImage(product ?? ({} as never)) ?? bannerSrc;
  const showBannerImage = Boolean(bannerSrc);
  const showThumbImage = Boolean(thumbSrc);
  useEffect(() => {
    if (!user?.id) {
      setWalletBalance(null);
      return;
    }
    let cancelled = false;
    supabase
      .from("profiles")
      .select("balance")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled)
          setWalletBalance(
            Number((data as { balance?: unknown } | null)?.balance ?? 0),
          );
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);
  const youtubeEmbed = useMemo(() => {
    const raw = String(product?.videoUrl ?? "").trim();
    if (!raw) return "";
    const id =
      raw.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/)?.[1] ??
      (/^[\w-]{6,}$/.test(raw) ? raw : "");
    return id ? `https://www.youtube-nocookie.com/embed/${id}` : "";
  }, [product]);
  const [successOrder, setSuccessOrder] = useState<null | {
    id: string;
    label: string;
    price: number;
    method: string;
    createdAt: string;
  }>(null);
  const adjustment = usePriceAdjustment();
  const related = useMemo(
    () =>
      product
        ? liveProducts
            .filter((p) => p.category === product.category && p.slug !== product.slug)
            .slice(0, 7)
        : [],
    [liveProducts, product],
  );
  // v7 — Product Information shows the 5 key rules for Free Fire BD
  // (BD-server-only, support if diamonds don't arrive, no liability for a
  // wrong player ID, check order history if cancelled, delivery time);
  // other products show all of their rules.
  const infoRules = useMemo(() => {
    if (!product) return [] as string[];
    if (product.slug !== "free-fire-bd") return product.rules as string[];
    const key = (product.rules as string[]).filter((r) =>
      /Bangladesh server|diamonds do not arrive|not responsible|order is cancelled|delivery is 1/i.test(
        r,
      ),
    );
    return key.length > 0 ? key : (product.rules as string[]).slice(0, 5);
  }, [product]);

  useEffect(() => {
    setPkgIdx(0);
    setPayMethod("");
    setLink("");
    setFieldValues({});
    setCheckedUid(null);
  }, [slug]);

  // Never leave an out-of-stock package selected.
  const packageList = useMemo(
    () => (product?.packages ?? []) as Array<Record<string, unknown>>,
    [product],
  );
  useEffect(() => {
    const current = packageList[pkgIdx];
    if (current && isPackageOutOfStock(current)) {
      const next = packageList.findIndex((p) => !isPackageOutOfStock(p));
      if (next >= 0 && next !== pkgIdx) setPkgIdx(next);
    }
  }, [pkgIdx, packageList]);

  if (!product) {
    // Server-rendered fallback so crawlers always get unique product content.
    if (seo) {
      return (
        <div className="container mx-auto max-w-2xl px-4 py-8">
          <h1 className="text-xl font-bold">{seo.name}</h1>
          {seo.description && (
            <p className="mt-3 text-sm text-muted-foreground">{seo.description}</p>
          )}
          {seo.price != null && (
            <p className="mt-3 text-sm font-semibold">From ৳{seo.price}</p>
          )}
          <p className="mt-4 text-sm text-muted-foreground">
            Instant automated delivery, secure wallet or instant payment, and 24/7 order support at
            MSFTA SHOP.
          </p>
          <div className="mt-6 space-y-3" aria-live="polite">
            <p className="text-sm font-medium text-muted-foreground">
              {t("common.loading", { defaultValue: "Loading…" })}
            </p>
            <div className="h-11 w-full animate-pulse rounded-xl bg-muted" />
            <div className="grid grid-cols-2 gap-3">
              <div className="h-16 animate-pulse rounded-xl bg-muted" />
              <div className="h-16 animate-pulse rounded-xl bg-muted" />
            </div>
            <div className="h-12 w-full animate-pulse rounded-xl bg-muted" />
          </div>
          <div className="mt-6 flex gap-4 text-sm">
            <Link to="/" className="text-primary underline">
              {t("common.home")}
            </Link>
            <Link to="/support" className="text-primary underline">
              {t("nav.support", { defaultValue: "Support" })}
            </Link>
          </div>
        </div>
      );
    }
    return (
      <div className="container mx-auto max-w-lg px-4 py-10 pb-24 text-center animate-in fade-in duration-300">
        <div className="rounded-3xl border border-border bg-card p-8 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#ED1C24]/10 text-red-700 dark:bg-red-500/15 dark:text-red-300">
            <ShoppingBag className="h-8 w-8" />
          </span>
          <h1 className="mt-4 text-2xl font-black tracking-tight">
            {isLoading ? t("common.loading", { defaultValue: "Loading…" }) : "এই প্রোডাক্টটি পাওয়া যায়নি"}
          </h1>
          {!isLoading && (
            <>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
                {t("payment.notFound")} দোকান থেকে অন্য প্রোডাক্ট বেছে নিন।
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <Link
                  to="/shop"
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-[#ED1C24] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 active:scale-[0.98]"
                >
                  <ShoppingBag className="h-4 w-4" /> দোকান দেখুন
                </Link>
                <Link
                  to="/"
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-background px-5 text-sm font-bold transition hover:bg-muted active:scale-[0.98]"
                >
                  {t("common.home")}
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const safeIdx = Math.min(
    pkgIdx,
    product.packages.length - 1 < 0 ? 0 : product.packages.length - 1,
  );
  const selected = product.packages[safeIdx] || { label: "N/A", price: 0 };
  const pkgPrices: number[] = product.packages
    .map((p: { price: number }) => Number(p.price) || 0)
    .filter((p: number) => p > 0);
  const fromPrice = pkgPrices.length ? Math.min(...pkgPrices) : Number(selected.price) || 0;
  const basePrice = applyAdjustment(selected.price, adjustment);
  const instantPrice = applyInstantExtra(basePrice, instantExtraPct);
  const isInstant = payMethod === "instant";
  const selectedPrice = isInstant ? instantPrice : basePrice;
  // I3: stock 0 (the admin's own out-of-stock definition) blocks ordering.
  const outOfStock = product?.stock === 0;
  // I5: payable after the applied coupon (server re-validates on order).
  const couponDiscount = appliedCoupon?.discount ?? 0;
  const payablePrice = Math.max(0, selectedPrice - couponDiscount);
  // Instant Pay adds the admin-set extra percent on top of the base price;
  // Wallet Pay has no extra charge. Shown as the Service Charge row.
  const serviceCharge = isInstant ? instantPrice - basePrice : 0;
  const checkUid = () => {
    const v = accountDetails.trim();
    if (!v) {
      setCheckedUid(null);
      return toast.error(t("topup.errAccount"));
    }
    setCheckedUid(v);
  };

  const applyCoupon = async () => {
    const code = couponCode.trim().toUpperCase();
    if (!code || appliedCoupon?.code === code) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const result = await quoteDiscountCode(code, selectedPrice);
      if (!result.ok) {
        setAppliedCoupon(null);
        setCouponError(result.reason);
        return;
      }
      setCouponCode(result.quote.code);
      setAppliedCoupon(result.quote);
      toast.success(
        result.quote.source === "redeem"
          ? `রিডিম ছাড় প্রয়োগ হয়েছে ✅ ছাড় ৳${result.quote.discount}`
          : `কুপন প্রয়োগ হয়েছে ✅ ছাড় ৳${result.quote.discount}`,
      );
    } catch (e) {
      setAppliedCoupon(null);
      setCouponError(e instanceof Error ? e.message : "কুপন যাচাই করা যায়নি।");
    } finally {
      setCouponLoading(false);
    }
  };

  const dynamicFields: ProductField[] = Array.isArray(product.inputFields)
    ? (product.inputFields as ProductField[])
    : [];
  const accountDetails =
    dynamicFields.length > 0 ? serializeFieldValues(dynamicFields, fieldValues) : link.trim();
  const setFieldValue = (key: string, value: string) =>
    setFieldValues((prev) => ({ ...prev, [key]: value }));

  const handleOrder = async () => {
    if (dynamicFields.length > 0) {
      const missing = firstMissingField(dynamicFields, fieldValues);
      if (missing) return toast.error(`${missing} is required`);
    } else if (!link.trim()) {
      return toast.error(t("topup.errAccount"));
    }
    if (!user) {
      toast.error(t("topup.errLogin"));
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
      return;
    }
    if (!payMethod) return toast.error(t("topup.errMethod"));
    if (outOfStock) return toast.error("এই প্রোডাক্টের স্টক শেষ হয়ে গেছে।");

    if (payMethod === "instant") {
      navigate({
        to: "/payment",
        search: {
          slug: product.slug,
          pkg: pkgIdx,
          link: accountDetails,
          method: "instant",
          coupon: appliedCoupon?.code ?? "",
        },
      });
      return;
    }

    setLoading(true);

    // Read admin-controlled payment rules from app_config
    const { data: cfgRows } = await supabase
      .from("app_config")
      .select("key,value")
      .in("key", [
        "payment_required_for_order",
        "allow_cod_or_free_order",
        "order_notice",
        "payment_mandatory_notice",
      ]);
    const cfg: Record<string, any> = {};
    (cfgRows ?? []).forEach((r: any) => {
      cfg[r.key] = r.value?.value ?? r.value;
    });
    const paymentRequired = cfg.payment_required_for_order !== false;
    const codAllowed = cfg.allow_cod_or_free_order === true;
    const notice =
      cfg.payment_mandatory_notice ||
      cfg.order_notice ||
      "Orders will not be accepted without payment.";

    // Wallet balance check — enforce when payment is required and COD is not allowed.
    // U2: the real profiles.balance. A failed balance read is NOT "৳0" —
    // it aborts with its own message instead of blocking the order on a
    // balance that was never actually read. The check uses the same
    // discounted (+coupon) price the UI shows and the DB charges (I2),
    // so it no longer fires "insufficient" when the funds are enough.
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("balance")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) {
      setLoading(false);
      toast.error("ওয়ালেট ব্যালেন্স যাচাই করা যায়নি। আবার চেষ্টা করুন।", {
        description: profileError.message,
      });
      return;
    }
    const balance = Number(profile?.balance ?? 0);

    if (paymentRequired && !codAllowed && balance < payablePrice) {
      setLoading(false);
      if (balance <= 0) {
        toast.error(`আপনার ওয়ালেট ব্যালেন্স ৳০। এই অর্ডারের জন্য ${money.format(payablePrice)} লাগবে। অনুগ্রহ করে ওয়ালেটে টাকা যোগ করুন।`);
      } else {
        toast.error(String(notice), {
          description: `Balance: ${money.format(balance)} — required: ${money.format(payablePrice)}. Please top up your wallet.`,
        });
      }
      return;
    }

    // Server-side order creation. Price, status and the wallet debit are all decided by the
    // database (create_user_order + the pricing trigger); the browser sends no price.
    let created: Awaited<ReturnType<typeof createUserOrder>>;
    try {
      created = await createUserOrder({
        productSlug: product.slug,
        packageLabel: selected.label,
        accountLink: accountDetails,
        paymentMethod: "Wallet Pay",
        couponCode: appliedCoupon?.source === "coupon" ? appliedCoupon.code : undefined,
        // v9.3 — redeem discount: only a redeem-sourced code goes here.
        redeemCode: appliedCoupon?.source === "redeem" ? appliedCoupon.code : undefined,
      });
    } catch (e) {
      setLoading(false);
      if ((e as { code?: string })?.code === "invalid_coupon" || (e as { code?: string })?.code === "invalid_redeem" || (e as { code?: string })?.code === "already_redeemed") setAppliedCoupon(null);
      return toast.error(e instanceof Error ? e.message : "Could not create the order.");
    }

    setLoading(false);
    void notifyOrderTelegram({
      data: { orderId: created.orderId },
    }).catch(() => {});
    setSuccessOrder({
      id: created.orderId.slice(0, 8),
      label: selected.label || product.name,
      price: created.price,
      method: t("topup.walletPay", { defaultValue: "Wallet Pay" }),
      createdAt: created.createdAt,
    });
  };

  return (
    <div
      key={product.slug}
      className="mx-auto w-full max-w-[1200px] px-4 py-6 pb-28 animate-in fade-in slide-in-from-bottom-4 duration-700"
    >
      {/* v7 — Product banner: wide art background, ~96px thumb, bold title,
          category tag + red "how to order" link. No price chips, no description. */}
      <div className="mt-4 overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_1px_3px_rgb(17_24_39/0.06)]">
        <div className="relative h-44 sm:h-52">
          {showBannerImage ? (
            <img
              src={bannerSrc}
              alt=""
              loading="eager"
              decoding="async"
              fetchPriority="high"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-[#FEF2F2] to-[#F3F4F6]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
          <div className="absolute bottom-0 start-0 flex items-end gap-4 p-4 sm:p-5">
            <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-white shadow-lg ring-2 ring-white">
              {showThumbImage ? (
                <img
                  src={thumbSrc}
                  alt=""
                  className="h-full w-full object-cover"
                  loading="lazy"
                />
              ) : (
                <BrandTile slug={product.slug} name={product.name} />
              )}
            </div>
            <div className="min-w-0 pb-1">
              <h1 className="text-xl font-black leading-tight text-white drop-shadow sm:text-2xl">
                {product.name}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-white ring-1 ring-inset ring-white/40">
                  {isFF ? "FREE FIRE" : product.category.toUpperCase()}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (youtubeEmbed) setShowVideo(true);
                    else navigate({ to: "/support" });
                  }}
                  className="text-xs font-bold text-[#FCA5A5] underline underline-offset-2 hover:text-white"
                >
                  কিভাবে অর্ডার করবেন?
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* v7 — TWO-COLUMN desktop: left ~2/3 Step 1, right ~1/3 Steps 2+3.
          Mobile stacks in order: Step 1, Step 2, Step 3. */}
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0">
      {/* Step 1 — Offer list (2-col compact rows) */}
      <section className="mb-6 rounded-2xl border bg-card p-4 shadow-[0_1px_2px_rgb(15_23_42/0.04)] animate-in fade-in slide-in-from-bottom-4 duration-700 delay-100 fill-mode-both">
        <SectionHeader n={1} title={t("topup.step1")} />
        <PackageSelector
          packages={product.packages as SelectablePackage[]}
          selectedIndex={safeIdx}
          onSelect={setPkgIdx}
          formatPrice={(p) => money.amount(applyAdjustment(p, adjustment))}
          currency={money.symbol}
          seedKey={product.slug}
        />
      </section>
        </div>
        <div className="min-w-0 space-y-6">

      {/* Step 2 */}
      <section className="mb-6 rounded-2xl border bg-card p-6 shadow-[0_1px_2px_rgb(15_23_42/0.04)] animate-in fade-in slide-in-from-bottom-4 duration-700 delay-200 fill-mode-both">
        <SectionHeader
          n={2}
          title={t("topup.step2")}
          right={
            youtubeEmbed ? (
              <button
                type="button"
                onClick={() => setShowVideo(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary transition hover:bg-primary/20 active:scale-95"
              >
                <PlayCircle className="h-4 w-4" /> {t("topup.howToOrder")}
              </button>
            ) : null
          }
        />
        <Label className="mb-1.5 block text-sm">{product.inputLabel}</Label>
        {dynamicFields.length === 0 ? (
          <Input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder={isFF ? "Player UID" : product.inputPlaceholder}
          />
        ) : (
          <div className="space-y-4">
            {dynamicFields.map((f) => (
              <div key={f.key} className="space-y-1.5">
                <Label className="block text-sm font-semibold">
                  {f.label}
                  {f.required !== false && <span className="ms-1 text-primary">*</span>}
                </Label>
                {f.type === "textarea" ? (
                  <textarea
                    value={fieldValues[f.key] ?? ""}
                    onChange={(e) => setFieldValue(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    rows={3}
                    className="w-full rounded-xl border bg-background px-3 py-2 text-sm shadow-sm outline-none focus:border-primary"
                  />
                ) : f.type === "select" ? (
                  <select
                    value={fieldValues[f.key] ?? ""}
                    onChange={(e) => setFieldValue(f.key, e.target.value)}
                    className="h-11 w-full rounded-xl border bg-background px-3 text-sm shadow-sm outline-none focus:border-primary"
                  >
                    <option value="">{f.placeholder || "Select an option"}</option>
                    {(f.options ?? []).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    type={f.type === "number" ? "number" : f.type === "text" ? "text" : f.type}
                    value={fieldValues[f.key] ?? ""}
                    onChange={(e) => setFieldValue(f.key, e.target.value)}
                    placeholder={f.placeholder}
                  />
                )}
                {f.help && <p className="text-[11px] text-muted-foreground">{f.help}</p>}
              </div>
            ))}
          </div>
        )}
        {!user && <p className="mt-2 text-xs text-primary">{t("topup.loginToOrder")}</p>}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={checkUid}
            disabled={!accountDetails.trim()}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#ED1C24] px-5 text-sm font-bold text-white shadow-sm transition hover:opacity-95 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" /> UID নিশ্চিত করুন
          </button>
          {checkedUid && (
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> UID নোট করা হয়েছে:{" "}
              <span className="font-mono">{checkedUid}</span>
              <span className="font-normal text-emerald-800">
                (শুধু ফরম্যাট যাচাই — গেমে নাম মেলানো হয়নি)
              </span>
            </span>
          )}
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[#6B7280]">
          ভুল করে অন্য আইডির UID দিলে সেই অর্ডারের টাকা ফেরত দেওয়া হবে না — UID
          দেওয়ার আগে যাচাই করে নিন।
        </p>
      </section>

      {/* Step 3 — Payment: wallet first, then Instant Pay (bKash / Nagad / Rocket on the payment page) */}
      <section className="mb-6 rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-[0_1px_3px_rgb(17_24_39/0.06)] animate-in fade-in slide-in-from-bottom-4 duration-700 delay-300 fill-mode-both">
        <SectionHeader n={3} title={t("topup.step3")} />
        <div className="grid gap-3 sm:grid-cols-2">
          {/* Wallet card — whole card selects, radio top-right, no button inside */}
          <button
            type="button"
            onClick={() => setPayMethod("wallet")}
            className={`relative flex flex-col items-center gap-2 rounded-2xl border-2 p-4 pt-6 text-center transition ${
              payMethod === "wallet"
                ? "border-[#ED1C24] bg-[#FEF2F2]"
                : "border-[#E5E7EB] bg-white hover:border-[#ED1C24]/40"
            }`}
          >
            <span
              aria-hidden
              className={`absolute right-3 top-3 grid h-5 w-5 place-items-center rounded-full border-2 ${
                payMethod === "wallet"
                  ? "border-[#ED1C24] bg-[#ED1C24] text-white"
                  : "border-[#D1D5DB] bg-white"
              }`}
            >
              {payMethod === "wallet" && <CheckCircle2 className="h-3.5 w-3.5" />}
            </span>
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-[#FEF2F2] text-[#ED1C24]">
              <Wallet className="h-6 w-6" />
            </span>
            <span className="text-sm font-bold text-[#111827]">
              {t("topup.walletPay", { defaultValue: "Wallet Pay" })}
            </span>
            <span className="text-xs text-[#6B7280]">
              {user
                ? `Balance ${money.amount(walletBalance ?? 0)} ${money.symbol}`
                : "লগইন করলে ব্যালেন্স দেখা যাবে"}
            </span>
          </button>
          {/* Instant Pay card — Auto Payment + bKash/Nagad/Rocket tiles */}
          <button
            type="button"
            onClick={() => setPayMethod("instant")}
            className={`relative flex flex-col items-center gap-2 rounded-2xl border-2 p-4 pt-6 text-center transition ${
              payMethod === "instant"
                ? "border-[#ED1C24] bg-[#FEF2F2]"
                : "border-[#E5E7EB] bg-white hover:border-[#ED1C24]/40"
            }`}
          >
            <span
              aria-hidden
              className={`absolute right-3 top-3 grid h-5 w-5 place-items-center rounded-full border-2 ${
                payMethod === "instant"
                  ? "border-[#ED1C24] bg-[#ED1C24] text-white"
                  : "border-[#D1D5DB] bg-white"
              }`}
            >
              {payMethod === "instant" && <CheckCircle2 className="h-3.5 w-3.5" />}
            </span>
            <InstantPayArt />
          </button>
        </div>
        <div className="mt-4 space-y-1.5 text-sm text-[#374151]">
          <p className="flex items-center gap-2">
            <span className="text-[#9CA3AF]">ⓘ</span>
            প্রোডাক্ট কিনতে আপনার প্রয়োজন{" "}
            <span className="font-black text-[#ED1C24]">
              {money.amount(payablePrice)} {money.symbol}
            </span>
          </p>
          <p className="flex items-center gap-2">
            <span className="text-[#9CA3AF]">ⓘ</span>
            আপনার অ্যাকাউন্ট ব্যালেন্স{" "}
            <span className="font-black text-[#ED1C24]">
              {user
                ? `${money.amount(walletBalance ?? 0)} ${money.symbol}`
                : "লগইন করলে দেখা যাবে"}
            </span>
          </p>
        </div>
      </section>

      {/* I5: coupon / redeem code */}
      <section className="mb-6 rounded-2xl border bg-card p-6 shadow-[0_1px_2px_rgb(15_23_42/0.04)] animate-in fade-in slide-in-from-bottom-4 duration-700 delay-400 fill-mode-both">
        {appliedCoupon ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-emerald-700">
              {appliedCoupon.source === "redeem" ? "রিডিম ছাড়" : "কুপন"} {appliedCoupon.code} প্রয়োগ হয়েছে ✅ ছাড় ৳{appliedCoupon.discount}
            </span>
            <button
              onClick={() => {
                setAppliedCoupon(null);
                setCouponCode("");
                setCouponError(null);
              }}
              className="text-xs font-bold text-muted-foreground hover:text-rose-600"
            >
              সরান
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <Label className="block text-sm font-semibold">কুপন / রিডিম কোড (যদি থাকে)</Label>
            <div className="flex gap-2">
              <Input
                value={couponCode}
                onChange={(e) => {
                  setCouponCode(e.target.value.toUpperCase());
                  setCouponError(null);
                }}
                placeholder="যেমন SAVE10"
                className="h-11 font-mono font-semibold tracking-wider"
                autoCapitalize="characters"
                spellCheck={false}
              />
              <Button
                onClick={() => void applyCoupon()}
                disabled={couponLoading || !couponCode.trim()}
                variant="outline"
                className="h-11 shrink-0 font-bold"
              >
                {couponLoading ? "যাচাই…" : "প্রয়োগ"}
              </Button>
            </div>
            {couponError && (
              <p className="text-xs font-medium text-rose-600">{couponError}</p>
            )}
          </div>
        )}
      </section>
        {/* Right — sticky order summary */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_1px_3px_rgb(17_24_39/0.06)]">
            <div className="flex items-center gap-3 border-b border-[#F3F4F6] p-4">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-[#F3F4F6]">
                {showThumbImage ? (
                  <img
                    src={thumbSrc}
                    alt=""
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <BrandTile slug={product.slug} name={product.name} />
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-black text-[#111827]">{product.name}</div>
                <div className="truncate text-xs text-[#6B7280]">{selected.label}</div>
              </div>
            </div>
            <div className="space-y-2.5 p-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#6B7280]">UID</span>
                <span className="max-w-[190px] truncate font-mono text-[13px] font-bold text-[#111827]">
                  {accountDetails || "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#6B7280]">Selected Package</span>
                <span className="text-right font-bold text-[#111827]">{selected.label}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#6B7280]">Price</span>
                <span className="font-bold text-[#111827]">
                  {money.amount(basePrice)} {money.symbol}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#6B7280]">Service Charge</span>
                <span className="font-bold text-[#111827]">
                  {money.amount(serviceCharge)} {money.symbol}
                </span>
              </div>
              {couponDiscount > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#6B7280]">{appliedCoupon?.source === "redeem" ? "রিডিম ছাড়" : "Coupon"} ({appliedCoupon?.code})</span>
                  <span className="font-bold text-emerald-700">
                    −{money.amount(couponDiscount)} {money.symbol}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-3 border-t border-[#F3F4F6] pt-3 text-base">
                <span className="font-black text-[#111827]">Total Pay</span>
                <span className="font-black text-[#ED1C24]">
                  {money.amount(payablePrice)} {money.symbol}
                </span>
              </div>
            </div>
            <div className="p-4 pt-0">
              {user ? (
                <Button
                  onClick={handleOrder}
                  disabled={loading || outOfStock}
                  className="h-12 w-full gap-2 bg-[#ED1C24] text-base font-bold text-white hover:bg-[#C81E1E]"
                >
                  <Zap className="h-4 w-4" />
                  {loading ? t("common.processing") : "BUY NOW"}
                </Button>
              ) : (
                <>
                  <Button
                    onClick={() => navigate({ to: "/auth", search: { mode: "login" } })}
                    className="h-12 w-full bg-[#ED1C24] text-base font-bold text-white hover:bg-[#C81E1E]"
                  >
                    LOGIN
                  </Button>
                  <p className="mt-2 text-center text-xs text-[#6B7280]">
                    Need to login to purchase
                  </p>
                </>
              )}
            </div>
          </div>
        </aside>
        </div>
      </div>

      {/* Total + Order */}
      {outOfStock && (
        <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-center">
          <p className="font-extrabold text-rose-800">এই প্রোডাক্টের স্টক শেষ</p>
          <p className="mt-1 text-xs text-rose-600">
            স্টক আসা মাত্র অর্ডার করা যাবে। সাপোর্টে জানতে WhatsApp করুন।
          </p>
        </div>
      )}
      <div className="sticky bottom-20 z-10 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-lg lg:hidden">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="text-xs text-muted-foreground">
              {t("topup.selected", { label: selected.label })}
            </div>
            <div className="text-xs text-muted-foreground">{t("topup.totalAmount")}</div>
          </div>
          <div className="text-right">
            {couponDiscount > 0 && (
              <div className="text-sm font-bold text-muted-foreground line-through">
                {money.amount(selectedPrice)} {money.symbol}
              </div>
            )}
            <div className="text-2xl font-extrabold text-primary">
              {money.amount(payablePrice)} {money.symbol}
            </div>
            {couponDiscount > 0 && (
              <div className="text-xs font-bold text-emerald-700">
                {appliedCoupon?.source === "redeem" ? "রিডিম ছাড়" : "কুপন ছাড়"}: −{money.amount(couponDiscount)} {money.symbol}
              </div>
            )}
          </div>
        </div>
        <Button
          onClick={handleOrder}
          disabled={loading || outOfStock}
          className="h-12 w-full gap-2 bg-primary text-base font-bold text-primary-foreground"
        >
          <Zap className="h-4 w-4" />
          {loading ? t("common.processing") : "BUY NOW"}
        </Button>
      </div>

      {/* Product Information */}
      <section className="mt-8 rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-[0_1px_3px_rgb(17_24_39/0.06)] animate-in fade-in slide-in-from-bottom-4 duration-700 delay-500 fill-mode-both">
        <h2 className="mb-3 text-base font-black uppercase tracking-wide text-[#111827]">
          Product Information
        </h2>
        <ul className="space-y-2 text-sm text-[#374151]">
          {infoRules.map((r: string, i: number) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden className="mt-0.5 shrink-0 font-black text-[#111827]">⊙</span>
              <span>{bengaliRule(r)}</span>
            </li>
          ))}
        </ul>
      </section>

      {related.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-4 text-center text-xl font-black uppercase tracking-wide text-[#111827]">{t("topup.related")}</h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-7">
            {related.map((p) => (
              <ProductCard key={p.slug} product={p} eager />
            ))}
          </div>
        </section>
      )}

      <div className="mt-6 flex items-center justify-center gap-4 text-sm">
        <Link to="/" className="inline-flex items-center gap-1 text-primary hover:underline">
          <ArrowLeft className="h-4 w-4 flip-rtl" /> {t("common.home")}
        </Link>
        <Link
          to="/wallet"
          className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary"
        >
          <Wallet className="h-4 w-4" /> {t("common.addMoney")}
        </Link>
      </div>

      {showVideo && youtubeEmbed && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setShowVideo(false)}
        >
          <div
            className="relative w-full max-w-2xl overflow-hidden rounded-2xl bg-card shadow-2xl animate-in zoom-in-95 duration-300"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-bold">
                <PlayCircle className="h-4 w-4 text-primary" /> {t("topup.howToOrder")}
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowVideo(false)}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="aspect-video w-full bg-black">
              <iframe
                src={`${youtubeEmbed}?autoplay=1&rel=0`}
                title={`How to order ${product.name}`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full"
              />
            </div>
          </div>
        </div>
      )}
      {successOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-md overflow-hidden rounded-3xl bg-card shadow-2xl animate-in zoom-in-95 duration-300">
            {/* Teal header */}
            <div className="relative bg-gradient-to-br from-[#ED1C24] to-[#991B1B] px-6 pb-8 pt-10 text-center text-white">
              <button
                onClick={() => {
                  setSuccessOrder(null);
                  navigate({ to: "/orders" });
                }}
                className="absolute end-4 top-4 grid h-9 w-9 place-items-center rounded-full bg-white/20 backdrop-blur transition hover:bg-white/30"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="pointer-events-none absolute -end-8 -top-8 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
              <div className="pointer-events-none absolute -start-6 bottom-0 h-24 w-24 rounded-full bg-white/10 blur-xl" />
              <div className="relative mx-auto grid h-24 w-24 place-items-center rounded-full bg-white/20 ring-4 ring-white/30">
                <CheckCircle2 className="h-14 w-14" strokeWidth={2.2} />
              </div>
              <h2 className="relative mt-4 text-2xl font-black tracking-tight">
                ✨ {t("topup.successTitle")} ✨
              </h2>
              <p className="relative mt-1 text-sm text-white/90">{t("topup.successSub")}</p>
            </div>

            {/* Body */}
            <div className="space-y-3 p-5">
              <div className="rounded-2xl border bg-muted/30 p-4">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#ED1C24]/10 text-red-700 dark:bg-red-500/15 dark:text-red-300">
                    <Package className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold">{product.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {successOrder.label}
                    </div>
                  </div>
                  <div className="text-lg font-black text-red-700 dark:text-red-300">
                    {money.amount(successOrder.price)} {money.symbol}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 border-t pt-3 text-xs">
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <Hash className="h-3.5 w-3.5" /> #{successOrder.id}
                  </div>
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <Wallet className="h-3.5 w-3.5" /> {successOrder.method}
                  </div>
                  <div className="col-span-2 flex items-center gap-1.5 text-muted-foreground">
                    <Calendar className="h-3.5 w-3.5" />{" "}
                    {new Date(successOrder.createdAt).toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-red-200 bg-red-50/60 p-4 dark:border-red-800/40 dark:bg-red-950/20">
                <div className="mb-2 text-sm font-bold text-red-700 dark:text-red-300">
                  {t("topup.nextSteps")}
                </div>
                <ul className="space-y-1.5 text-xs">
                  <li className="flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5 text-[#ED1C24]" /> {t("topup.nextReview")}
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#ED1C24]" /> {t("topup.nextDelivery")}
                  </li>
                  <li className="flex items-center gap-2">
                    <Package className="h-3.5 w-3.5 text-[#ED1C24]" /> {t("topup.nextTrack")}
                  </li>
                </ul>
              </div>

              <Button
                onClick={() => {
                  setSuccessOrder(null);
                  navigate({ to: "/orders" });
                }}
                className="h-12 w-full gap-2 bg-gradient-to-r from-[#ED1C24] to-[#991B1B] text-base font-bold text-white hover:from-[#C81E1E] hover:to-[#7F1D1D]"
              >
                {t("topup.viewOrder")} →
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
