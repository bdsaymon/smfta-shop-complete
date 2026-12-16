import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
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
  GatewayTiles,
  JineShopMark,
  bengaliRule,
  isFreeFireProduct,
  localFallbackFor,
  resolveProductImage,
} from "@/components/site/product-art";
import {
  PackageSelector,
  SectionHeader,
  isPackageOutOfStock,
  type SelectablePackage,
} from "@/components/site/PackageSelector";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/lib/db";
import { createUserOrder, quoteDiscountCode, type DiscountQuote } from "@/lib/orders-api";
import { toast } from "sonner";
import {
  Check,
  CheckCircle2,
  ArrowLeft,
  Zap,
  Wallet,
  X,
  Package,
  Hash,
  Calendar,
  Clock,
  PlayCircle,
  ShoppingBag,
  FileText,
  ExternalLink,
} from "lucide-react";
import {
  usePriceAdjustment,
  applyAdjustment,
  useInstantExtraPercent,
  applyInstantExtra,
} from "@/lib/price";
import { firstMissingField, serializeFieldValues, type ProductField } from "@/lib/product-fields";
import { notifyOrderTelegram } from "@/lib/telegram-notify.functions";
import { getProductSeo, type ProductSeo } from "@/lib/product-seo.functions";
import { JINESHOP_PRODUCTS } from "@/lib/jineshop-catalog";
import type { Product } from "@/lib/catalog.types";
import { siteUrl } from "@/lib/site-url";

function findCachedProduct(list: Product[] | undefined, slug: string): Product | null {
  if (!Array.isArray(list) || !slug) return null;
  const key = slug.trim();
  return (
    list.find(
      (p) =>
        p.slug === key ||
        (key === "free-fire-bd" && p.slug === "freefire-diamond") ||
        (key === "freefire-unipin" && p.slug === "unipin-voucher"),
    ) ?? null
  );
}

export const Route = createFileRoute("/topup/$slug")({
  staleTime: 5 * 60 * 1000,
  gcTime: 10 * 60 * 1000,
  shouldReload: false,
  loader: async ({ params, context }) => {
    const slug = params.slug;

    // Fast path on client navigation: read instantaneously from React Query live catalog
    // or bundled fallback so clicking any product transitions in <16ms with zero blocking.
    if (typeof window !== "undefined") {
      const cachedList = context.queryClient.getQueryData<Product[]>(["live-catalog-products"]);
      const instantProduct =
        findCachedProduct(cachedList, slug) ?? findCachedProduct(JINESHOP_PRODUCTS, slug);
      if (instantProduct) {
        return { product: instantProduct, seo: null as ProductSeo | null, slug };
      }
      // Brand-new custom product not in cache yet: quick bounded lookup without SEO RPC
      let fetched: Awaited<ReturnType<typeof fetchProductBySlug>> = null;
      try {
        fetched = await Promise.race([
          fetchProductBySlug(slug),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
        ]);
      } catch {
        fetched = null;
      }
      return { product: fetched, seo: null as ProductSeo | null, slug };
    }

    // SSR path: resolve product + SEO metadata for crawlers/initial HTML
    let dbProduct: Awaited<ReturnType<typeof fetchProductBySlug>> = null;
    let seo: ProductSeo | null = null;
    try {
      const [productRes, seoRes] = await Promise.race([
        Promise.allSettled([
          fetchProductBySlug(slug),
          getProductSeo({ data: { slug } }),
        ]),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Topup load timed out")), 3500),
        ),
      ]);
      if (productRes.status === "fulfilled") dbProduct = productRes.value;
      if (!dbProduct && seoRes.status === "fulfilled") seo = seoRes.value;
    } catch {
      dbProduct = findCachedProduct(JINESHOP_PRODUCTS, slug);
      seo = null;
    }
    return { product: dbProduct, seo, slug };
  },
  head: ({ loaderData }) => {
    const p = loaderData?.product;
    const seo = loaderData?.seo ?? null;
    const url = siteUrl(`/topup/${loaderData?.slug ?? ""}`);
    const cleanName = (p?.name || seo?.name || "Top-Up").replace(
      /JineShop|JIN ESHOP|MSFTA SHOP/gi,
      "SMFTA SHOP",
    );
    const title = `${cleanName} — SMFTA SHOP`;
    const description =
      `Buy ${cleanName} at SMFTA SHOP. ২ সেকেন্ডে টপআপ, নিরাপদ Wallet Pay ও Instant Pay এবং ২৪/৭ সাপোর্ট।`.slice(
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
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
  component: TopupPage,
});

function TopupPage() {
  const { product: loaderProduct, seo, slug } = Route.useLoaderData();
  const { getProduct: getLiveProduct, products: liveProducts, isLoading } = useLiveCatalog();
  const product = getLiveProduct(slug) ?? loaderProduct;
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const money = useMoney();
  const instantExtraPct = useInstantExtraPercent();

  const [pkgIdx, setPkgIdx] = useState(0);
  const [link, setLink] = useState("");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [payMethod, setPayMethod] = useState<string>("wallet");
  const [loading, setLoading] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<DiscountQuote | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkedUid, setCheckedUid] = useState<string | null>(null);
  const [walletBalance, setWalletBalance] = useState<number | null>(
    profile?.balance != null ? Number(profile.balance) : null,
  );
  const [thumbFailedPrimary, setThumbFailedPrimary] = useState(false);
  const [thumbFailedFallback, setThumbFailedFallback] = useState(false);

  const isFF = product ? isFreeFireProduct(product) : false;
  const primaryArt = product ? resolveProductImage(product) : undefined;
  const fallbackArt = product ? localFallbackFor(product.slug) : undefined;
  const thumbSrc = !thumbFailedPrimary
    ? primaryArt
    : !thumbFailedFallback
      ? fallbackArt
      : undefined;
  const showThumbImage = Boolean(thumbSrc);

  useEffect(() => {
    if (!user?.id) {
      setWalletBalance(null);
      return;
    }
    if (profile?.balance != null) {
      setWalletBalance(Number(profile.balance));
    }
    let cancelled = false;
    supabase
      .from("profiles")
      .select("balance")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }: { data: any }) => {
        if (!cancelled && data != null)
          setWalletBalance(Number((data as { balance?: unknown } | null)?.balance ?? 0));
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, profile?.balance]);

  const youtubeEmbed = useMemo(() => {
    const raw = String(product?.videoUrl ?? "https://youtu.be/PcuoRFo-n4E").trim();
    if (!raw) return "";
    const id =
      raw.match(
        /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/,
      )?.[1] ?? (/^[\w-]{6,}$/.test(raw) ? raw : "");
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

  const infoRules = useMemo(() => {
    if (!product) return [] as string[];
    return (product.rules as string[]).length > 0
      ? (product.rules as string[])
      : [
          "শুধুমাত্র Bangladesh Server এ ID Code দিয়ে টপ আপ হবে!",
          "Player ID Code ভুল দিয়ে Diamond না পেলে SMFTA SHOP কর্তৃপক্ষ দায়ী নয়।",
          "অর্ডার Complete হওয়ার পরেও আইডিতে ডায়মন্ড না গেলে সাপোর্টে মেসেজ দিন।",
          "অর্ডার Cancel হলে কি কারণে তা Cancel হয়েছে তা অর্ডার হিস্টোরিতে দেওয়া থাকে অনুগ্রহ করে দেখে পুনরায় সঠিক তথ্য দিয়ে অর্ডার করবেন।",
        ];
  }, [product]);

  useEffect(() => {
    setPkgIdx(0);
    setPayMethod("wallet");
    setLink("");
    setFieldValues({});
    setCheckedUid(null);
    setThumbFailedPrimary(false);
    setThumbFailedFallback(false);
  }, [slug]);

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
    if (seo) {
      return (
        <div className="container mx-auto max-w-2xl px-4 py-8">
          <h1 className="text-xl font-bold">{seo.name}</h1>
          {seo.description && (
            <p className="mt-3 text-sm text-muted-foreground">{seo.description}</p>
          )}
        </div>
      );
    }
    return (
      <div className="container mx-auto max-w-lg px-4 py-10 pb-24 text-center">
        <div className="rounded-3xl border border-border bg-card p-8 shadow-2xs">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#EEF2FF] text-[#1E1B4B]">
            <ShoppingBag className="h-8 w-8" />
          </span>
          <h1 className="mt-4 text-2xl font-black tracking-tight text-[#1E1B4B]">
            {isLoading ? "লোড হচ্ছে…" : "এই প্রোডাক্টটি পাওয়া যায়নি"}
          </h1>
          {!isLoading && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <Link
                to="/shop"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E1B4B] px-5 text-sm font-bold text-white"
              >
                <ShoppingBag className="h-4 w-4" /> সব টপ-আপ দেখুন
              </Link>
              <Link
                to="/"
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-background px-5 text-sm font-bold"
              >
                হোম পেজ
              </Link>
            </div>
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
  const basePrice = applyAdjustment(selected.price, adjustment);
  const instantPrice = applyInstantExtra(basePrice, instantExtraPct);
  const isInstant = payMethod === "instant";
  const selectedPrice = isInstant ? instantPrice : basePrice;
  const outOfStock = product?.stock === 0;
  const couponDiscount = appliedCoupon?.discount ?? 0;
  const payablePrice = Math.max(0, selectedPrice - couponDiscount);

  const dynamicFields: ProductField[] = Array.isArray(product.inputFields)
    ? (product.inputFields as ProductField[])
    : [];
  const accountDetails =
    dynamicFields.length > 0 ? serializeFieldValues(dynamicFields, fieldValues) : link.trim();
  const setFieldValue = (key: string, value: string) =>
    setFieldValues((prev) => ({ ...prev, [key]: value }));

  const checkUid = () => {
    const v = accountDetails.trim();
    if (!v) {
      setCheckedUid(null);
      return toast.error("অনুগ্রহ করে আগে আপনার ইউ আইডি লিখুন");
    }
    setCheckedUid(v);
    toast.success(`গেম আইডি চেক করা হয়েছে: ${v}`);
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
      toast.success(`কুপন প্রয়োগ হয়েছে ✅ ছাড় ৳${result.quote.discount}`);
    } catch (e) {
      setAppliedCoupon(null);
      setCouponError(e instanceof Error ? e.message : "কুপন যাচাই করা যায়নি।");
    } finally {
      setCouponLoading(false);
    }
  };

  const handleOrder = async () => {
    if (!user) {
      navigate({ to: "/auth", search: { mode: "login" } as never });
      return;
    }
    if (dynamicFields.length > 0) {
      const missing = firstMissingField(dynamicFields, fieldValues);
      if (missing) return toast.error(`${missing} দিতে হবে`);
    } else if (!link.trim()) {
      return toast.error("অনুগ্রহ করে আপনার ইউ আইডি / অ্যাকাউন্ট তথ্য দিন");
    }
    if (!payMethod) return toast.error("পেমেন্ট অপশন সিলেক্ট করুন");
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

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("balance")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) {
      setLoading(false);
      toast.error("ওয়ালেট ব্যালেন্স যাচাই করা যায়নি। আবার চেষ্টা করুন।");
      return;
    }
    const balance = Number(profile?.balance ?? 0);

    if (paymentRequired && !codAllowed && balance < payablePrice) {
      setLoading(false);
      toast.error(
        `আপনার ওয়ালেট ব্যালেন্স অপ্রতুল। এই অর্ডারের জন্য BDT ${money.amount(payablePrice)} প্রয়োজন।`,
        { description: String(notice) },
      );
      return;
    }

    let created: Awaited<ReturnType<typeof createUserOrder>>;
    try {
      created = await createUserOrder({
        productSlug: product.slug,
        packageLabel: selected.label,
        accountLink: accountDetails,
        paymentMethod: "Wallet Pay",
        couponCode: appliedCoupon?.source === "coupon" ? appliedCoupon.code : undefined,
        redeemCode: appliedCoupon?.source === "redeem" ? appliedCoupon.code : undefined,
      });
    } catch (e) {
      setLoading(false);
      return toast.error(e instanceof Error ? e.message : "Could not create the order.");
    }

    setLoading(false);
    void notifyOrderTelegram({ data: { orderId: created.orderId } }).catch(() => {});
    setSuccessOrder({
      id: created.orderId.slice(0, 8),
      label: selected.label || product.name,
      price: created.price,
      method: "Wallet Pay",
      createdAt: created.createdAt,
    });
  };

  // SMFTA SHOP product header title (for free-fire-bd uses SMFTA SHOP's exact header title)
  const headerTitle =
    product.slug === "free-fire-bd"
      ? "FF IDCODE TOPUP (BANGLADESH SERVER)"
      : product.name;

  return (
    <div
      key={product.slug}
      className="mx-auto w-full max-w-[1100px] px-3 py-3 pb-24 sm:px-4 sm:py-5 sm:pb-28"
    >
      {/* SMFTA SHOP Top Product Header Card: light gradient card with square thumbnail on left + title & "⚡ ২ সেকেন্ডে টপআপ" pill */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-gradient-to-r from-white via-slate-50 to-indigo-50/80 p-3.5 shadow-2xs sm:p-5">
        <div
          aria-hidden
          className="pointer-events-none absolute -end-8 -top-10 h-36 w-36 rounded-full bg-indigo-200/35 blur-2xl"
        />
        <div className="relative flex items-center gap-3.5 sm:gap-5">
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-2xs sm:h-20 sm:w-20">
            {showThumbImage ? (
              <img
                src={thumbSrc}
                alt={headerTitle}
                onError={() => {
                  if (!thumbFailedPrimary) setThumbFailedPrimary(true);
                  else setThumbFailedFallback(true);
                }}
                className="h-full w-full rounded-lg object-cover"
                loading="eager"
              />
            ) : (
              <BrandTile slug={product.slug} name={product.name} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-black uppercase leading-snug tracking-tight text-[#1E1B4B] sm:text-xl">
              {headerTitle}
            </h1>
            {product.description &&
              product.description.trim().toUpperCase() !== headerTitle.trim().toUpperCase() && (
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#4B5563] sm:text-sm">
                  {product.description}
                </p>
              )}
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4F46E5] sm:text-xs">
                <Zap className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                {product.deliveryTime || "২ সেকেন্ডে টপআপ"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* SMFTA SHOP 2-Column Layout on Desktop (Left: Step 1 Select Recharge; Right: Step 2 Account Info + Step 3 Select one option) */}
      <div className="mt-4 grid items-start gap-4 sm:mt-5 sm:gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        {/* Left column: Step 1 Select Recharge */}
        <div className="min-w-0">
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-3.5 shadow-2xs sm:p-5">
            <SectionHeader n={1} title="Select Recharge" />
            <PackageSelector
              packages={product.packages as SelectablePackage[]}
              selectedIndex={safeIdx}
              onSelect={setPkgIdx}
              formatPrice={(p) => money.amount(applyAdjustment(p, adjustment))}
              currency={money.symbol}
              seedKey={product.slug}
            />
            <div className="mt-3.5 border-t border-slate-100 pt-2.5">
              <button
                type="button"
                onClick={() => {
                  if (youtubeEmbed) setShowVideo(true);
                  else navigate({ to: "/support" });
                }}
                className="inline-flex items-center gap-1 text-xs font-extrabold text-[#EA580C] transition hover:underline sm:text-sm"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                কিভাবে অর্ডার করবেন? →
              </button>
            </div>
          </section>
        </div>

        {/* Right column: Step 2 Account Info + Step 3 Select one option */}
        <div className="min-w-0 space-y-4 sm:space-y-5">
          {/* Step 2: Account Info */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-3.5 shadow-2xs sm:p-5">
            <SectionHeader n={2} title="Account Info" />
            <Label className="mb-1.5 block text-xs font-bold text-[#1E1B4B] sm:text-sm">
              {product.inputLabel || "আপনার ইউ আইডি দিন"}
            </Label>
            {dynamicFields.length === 0 ? (
              <Input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder={product.inputPlaceholder || "আপনার ইউ আইডি দিন"}
                className="h-10 rounded-lg border-slate-300 bg-white text-sm focus:border-[#1E1B4B]"
              />
            ) : (
              <div className="space-y-3">
                {dynamicFields.map((f) => (
                  <div key={f.key} className="space-y-1">
                    <Label className="block text-xs font-bold text-[#1E1B4B]">
                      {f.label}
                      {f.required !== false && <span className="ms-1 text-rose-600">*</span>}
                    </Label>
                    <Input
                      type={f.type === "number" ? "number" : "text"}
                      value={fieldValues[f.key] ?? ""}
                      onChange={(e) => setFieldValue(f.key, e.target.value)}
                      placeholder={f.placeholder}
                      className="h-10 rounded-lg border-slate-300 bg-white text-sm"
                    />
                  </div>
                ))}
              </div>
            )}

            {product.category === "ff-top-up" || product.category === "games-top-up" ? (
              <>
                <button
                  type="button"
                  onClick={checkUid}
                  className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#1E1B4B] px-4 text-xs font-bold text-white shadow-2xs transition hover:bg-[#312E81] active:scale-[0.99] sm:h-11 sm:text-sm"
                >
                  আপনার গেম আইডির নাম চেক করুন
                </button>

                {checkedUid && (
                  <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    গেম আইডি কোড: <span className="font-mono">{checkedUid}</span>
                  </p>
                )}
              </>
            ) : (
              <p className="mt-2.5 text-xs leading-relaxed text-[#6B7280]">
                অর্ডার কনফার্ম হলে অ্যাকাউন্ট/সাবস্ক্রিপশন ডিটেইলস সরাসরি আপনার দেওয়া WhatsApp
                নাম্বার বা ইমেইলে পাঠানো হবে।
              </p>
            )}
          </section>

          {/* Step 3: Select one option (Wallet Pay / Instant Pay) */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-3.5 shadow-2xs sm:p-5">
            <SectionHeader n={3} title="Select one option" />
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              {/* Wallet Pay Card */}
              <button
                type="button"
                onClick={() => setPayMethod("wallet")}
                className={`relative flex flex-col overflow-hidden rounded-xl border text-center transition ${
                  payMethod === "wallet"
                    ? "border-[#1E1B4B] ring-1 ring-[#1E1B4B]"
                    : "border-[#E5E7EB] hover:border-indigo-300"
                }`}
              >
                {payMethod === "wallet" && (
                  <span
                    aria-hidden
                    className="absolute start-0 top-0 z-10 flex h-5 w-5 items-center justify-center rounded-ee-lg bg-[#1E1B4B] text-white"
                  >
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                )}
                <div className="flex flex-1 flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#EEF2FF] via-indigo-50 to-purple-100/70 px-2 py-4 sm:py-5">
                  <div className="flex items-center gap-1.5">
                    <JineShopMark className="h-6 w-6 sm:h-7 sm:w-7" />
                    <div className="text-left leading-none">
                      <span className="block text-[10px] font-black text-[#4F46E5]">SMFTA SHOP</span>
                      <span className="block text-xs font-black text-[#1E1B4B] sm:text-sm">
                        ওয়ালেট পেমেন্ট
                      </span>
                    </div>
                  </div>
                </div>
                <div className="border-t border-[#E5E7EB] bg-slate-100 py-1.5 text-[11px] font-bold text-[#1E1B4B] sm:text-xs">
                  Wallet Pay
                </div>
              </button>

              {/* Instant Pay Card */}
              <button
                type="button"
                onClick={() => setPayMethod("instant")}
                className={`relative flex flex-col overflow-hidden rounded-xl border text-center transition ${
                  payMethod === "instant"
                    ? "border-[#1E1B4B] ring-1 ring-[#1E1B4B]"
                    : "border-[#E5E7EB] hover:border-indigo-300"
                }`}
              >
                {payMethod === "instant" && (
                  <span
                    aria-hidden
                    className="absolute start-0 top-0 z-10 flex h-5 w-5 items-center justify-center rounded-ee-lg bg-[#1E1B4B] text-white"
                  >
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                )}
                <div className="flex flex-1 flex-col items-center justify-center gap-1.5 bg-white px-2 py-4 sm:py-5">
                  <GatewayTiles size="sm" />
                </div>
                <div className="border-t border-[#E5E7EB] bg-slate-100 py-1.5 text-[11px] font-bold text-[#1E1B4B] sm:text-xs">
                  Instant Pay
                </div>
              </button>
            </div>

            {/* Price requirement & Login notice */}
            <div className="mt-3.5 space-y-1.5 text-xs sm:text-sm">
              <p className="flex items-center gap-1.5 font-semibold text-[#374151]">
                <span className="text-[#4F46E5]">ⓘ</span>
                প্রোডাক্ট কিনতে আপনার প্রয়োজন{" "}
                <span className="font-black text-[#1E1B4B]">
                  {money.amount(payablePrice)} টাকা।
                </span>
              </p>
              {user ? (
                <p className="flex items-center gap-1.5 font-semibold text-[#374151]">
                  <span className="text-[#4F46E5]">ⓘ</span>
                  আপনার ওয়ালেট ব্যালেন্স{" "}
                  <span className="font-black text-[#1E1B4B]">
                    {money.amount(walletBalance ?? 0)} টাকা।
                  </span>
                </p>
              ) : (
                <p className="flex items-center gap-1.5 font-bold text-[#EA580C]">
                  <span>ⓘ</span> Please Login To Purchase
                </p>
              )}
            </div>

            {/* Optional coupon code collapsible/inline */}
            <div className="mt-3 border-t border-slate-100 pt-3">
              {appliedCoupon ? (
                <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
                  <span>
                    কুপন {appliedCoupon.code} প্রয়োগ হয়েছে (−৳{appliedCoupon.discount})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedCoupon(null);
                      setCouponCode("");
                      setCouponError(null);
                    }}
                    className="text-rose-600 hover:underline"
                  >
                    সরান
                  </button>
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <Input
                    value={couponCode}
                    onChange={(e) => {
                      setCouponCode(e.target.value.toUpperCase());
                      setCouponError(null);
                    }}
                    placeholder="Coupon / Promo Code (Optional)"
                    className="h-9 text-xs font-semibold"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void applyCoupon()}
                    disabled={couponLoading || !couponCode.trim()}
                    className="h-9 shrink-0 px-3 text-xs font-bold"
                  >
                    {couponLoading ? "..." : "Apply"}
                  </Button>
                </div>
              )}
              {couponError && (
                <p className="mt-1 text-[11px] font-semibold text-rose-600">{couponError}</p>
              )}
            </div>

            {/* Primary CTA button matching SMFTA SHOP ("Login" when logged out, "Buy Now" when logged in) */}
            <button
              type="button"
              onClick={() => void handleOrder()}
              disabled={loading || outOfStock}
              className="mt-3.5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1E1B4B] px-5 text-sm font-black text-white shadow-sm transition hover:bg-[#312E81] active:scale-[0.99] disabled:opacity-50"
            >
              {user ? (loading ? "প্রসেসিং হচ্ছে…" : `Buy Now (BDT ${money.amount(payablePrice)})`) : "Login"}
            </button>
          </section>
        </div>
      </div>

      {/* SMFTA SHOP Rules & Conditions Card */}
      <section className="mt-5 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-2xs sm:mt-6 sm:p-5">
        <div className="mb-3 flex items-center gap-2 border-b border-slate-100 pb-2.5">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#EEF2FF] text-[#4F46E5]">
            <FileText className="h-4 w-4" />
          </span>
          <h2 className="text-sm font-black text-[#1E1B4B] sm:text-base">Rules &amp; Conditions</h2>
        </div>
        <ul className="space-y-2 text-xs leading-relaxed text-[#374151] sm:text-sm">
          {infoRules.map((r: string, i: number) => (
            <li key={i} className="flex items-start gap-2">
              <span aria-hidden className="mt-0.5 shrink-0 font-black text-[#4F46E5]">
                ◉
              </span>
              <span className="font-medium">{bengaliRule(r)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] font-semibold text-[#6B7280] sm:text-xs">
          Tags: <span className="text-[#1E1B4B]">{product.name}, SMFTA SHOP, Instant Topup</span>
        </div>
      </section>

      {/* Related Products */}
      {related.length > 0 && (
        <section className="mt-6 sm:mt-8">
          <h2 className="mb-3 text-center text-sm font-black uppercase tracking-wider text-[#1E1B4B] sm:mb-4 sm:text-lg">
            RELATED TOP-UP
          </h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 md:grid-cols-6 lg:grid-cols-7">
            {related.map((p) => (
              <ProductCard key={p.slug} product={p} eager />
            ))}
          </div>
        </section>
      )}

      {showVideo && youtubeEmbed && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setShowVideo(false)}
        >
          <div
            className="relative w-full max-w-2xl overflow-hidden rounded-2xl bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1E1B4B]">
                <PlayCircle className="h-4 w-4 text-[#4F46E5]" /> কিভাবে অর্ডার করবেন?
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="relative w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="relative bg-gradient-to-br from-[#1E1B4B] to-[#4F46E5] px-6 pb-8 pt-10 text-center text-white">
              <button
                onClick={() => {
                  setSuccessOrder(null);
                  navigate({ to: "/orders" });
                }}
                className="absolute end-4 top-4 grid h-9 w-9 place-items-center rounded-full bg-white/20 transition hover:bg-white/30"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="relative mx-auto grid h-20 w-20 place-items-center rounded-full bg-white/20 ring-4 ring-white/30">
                <CheckCircle2 className="h-12 w-12" strokeWidth={2.2} />
              </div>
              <h2 className="relative mt-4 text-2xl font-black tracking-tight">
                অর্ডার সফল হয়েছে!
              </h2>
              <p className="relative mt-1 text-sm text-indigo-100">
                ২ সেকেন্ডের মধ্যে আপনার ডেলিভারি সম্পন্ন হবে।
              </p>
            </div>

            <div className="space-y-3 p-5">
              <div className="rounded-2xl border bg-slate-50 p-4">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#EEF2FF] text-[#1E1B4B]">
                    <Package className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-[#1E1B4B]">{product.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {successOrder.label}
                    </div>
                  </div>
                  <div className="text-lg font-black text-[#1E1B4B]">
                    BDT {money.amount(successOrder.price)}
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

              <Button
                onClick={() => {
                  setSuccessOrder(null);
                  navigate({ to: "/orders" });
                }}
                className="h-11 w-full gap-2 bg-[#1E1B4B] text-sm font-bold text-white hover:bg-[#312E81]"
              >
                অর্ডার স্ট্যাটাস দেখুন →
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
