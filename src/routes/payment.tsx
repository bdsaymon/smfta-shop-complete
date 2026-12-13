import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { useMoney } from "@/lib/country";
import { useLiveCatalog } from "@/hooks/use-live-catalog";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/lib/db";
import { apiUrl } from "@/lib/api-url";
import { createUserOrder, quoteDiscountCode, type DiscountQuote } from "@/lib/orders-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  ArrowLeft,
  Copy,
  CheckCircle2,
  RefreshCw,
  MessageCircle,
  ShieldCheck,
  Clock,
  AlertCircle,
  X,
  Sparkles,
  Loader2,
  ShoppingBag,
} from "lucide-react";
import { ProductCard } from "@/components/site/ProductCard";
import {
  usePriceAdjustment,
  applyAdjustment,
  formatBDT,
  useInstantExtraPercent,
  applyInstantExtra,
  useSupportWhatsapp,
} from "@/lib/price";
import {
  gatewayTone,
  usePaymentGateways,
  type PaymentGateway,
} from "@/hooks/use-payment-gateways";
import { notifyOrderTelegram } from "@/lib/telegram-notify.functions";
import {
  GatewayLogo,
  gatewayInstructionTone,
  gatewayButtonTone,
  gatewayGradient,
  StepIndicator,
  CopyableRow,
  PaymentTrustBanner,
  detectGatewayKind,
  copyForGateway,
  normalizeTrxId,
  isLikelyTrxId,
  isLikelyPhone,
  nextPollDelay,
  GatewayInstructionCard,
} from "@/components/site/GatewayVisuals";

const searchSchema = z.object({
  // v4 — slug ঐচ্ছিক: /payment সরাসরি খুললে (slug ছাড়া) zod 500 দিতো।
  // এখন slug না থাকলে বন্ধুত্বপূর্ণ "প্রোডাক্ট বেছে নিন" পেজ দেখায়।
  // H-1 — TanStack Router সার্চ প্যারাম JSON-পার্স করে, তাই শুধু সংখ্যার
  // UID (link=123456) সংখ্যা হয়ে যায়; z.string() তখন 500 দিতো।
  // z.coerce.string() সব সার্চ ভ্যালুকে স্ট্রিংয়ে নেয়।
  slug: z.coerce.string().optional(),
  pkg: z.coerce.number().int().min(0).default(0),
  link: z.coerce.string().default(""),
  method: z.coerce.string().default(""),
  // I5: coupon carried over from the top-up page (validated again on the server).
  coupon: z.coerce.string().default(""),
});

export const Route = createFileRoute("/payment")({
  validateSearch: (s) => searchSchema.parse(s),
  head: () => ({
    meta: [
      { title: "Payment — SMFTA SHOP" },
      {
        name: "description",
        content: "Complete your SMFTA SHOP order payment in 3 easy steps.",
      },
      { name: "robots", content: "noindex, follow" },
      { property: "og:title", content: "Payment — SMFTA SHOP" },
      {
        property: "og:description",
        content: "Complete your SMFTA SHOP order payment securely.",
      },
    ],
  }),
  component: PaymentPage,
});

type VerifyStatus =
  | "pending"
  | "verified"
  | "manual_review"
  | "duplicate"
  | "failed"
  | "unpaid";

type WizardStep = 1 | 2 | 3;

const STEP_LABELS_BN = ["অ্যাকাউন্ট", "পেমেন্ট মাধ্যম", "ভেরিফাই"];

function PaymentPage() {
  const { slug, pkg, link, method: initialMethod, coupon: initialCoupon } = Route.useSearch();
  const { user, session, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const money = useMoney();
  const { getProduct: getLiveProduct, products: liveProducts, isLoading } = useLiveCatalog();
  const {
    gateways,
    loading: gatewaysLoading,
    error: gatewaysError,
    refetch: refetchGateways,
  } = usePaymentGateways();

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
      return;
    }
  }, [user, authLoading, navigate]);

  const product = slug ? getLiveProduct(slug) : undefined;
  const selected = product?.packages[pkg];
  const adjustment = usePriceAdjustment();
  const instantExtraPct = useInstantExtraPercent();
  const basePrice = selected ? applyAdjustment(selected.price, adjustment) : 0;
  const isInstant = initialMethod === "instant";
  const finalPrice = isInstant ? applyInstantExtra(basePrice, instantExtraPct) : basePrice;
  // I3: stock 0 (the admin's own out-of-stock definition) blocks checkout.
  const outOfStock = product?.stock === 0;

  const [step, setStep] = useState<WizardStep>(1);
  const [gatewayId, setGatewayId] = useState<string>(initialMethod || "");
  const [sender, setSender] = useState("");
  const [trxId, setTrxId] = useState("");
  const [loading, setLoading] = useState(false);

  // I5: coupon code — validated against the coupons table (active, in
  // window, within usage limit, min order met). The server re-validates
  // and records the redemption, so this quote only changes the display.
  // v9.3: a percent-type redeem code is accepted in the same box
  // (quoteDiscountCode tries coupon first, then redeem) — the server
  // re-validates and records that redemption too.
  const [couponCode, setCouponCode] = useState(initialCoupon || "");
  const [appliedCoupon, setAppliedCoupon] = useState<DiscountQuote | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const couponDiscount = appliedCoupon?.discount ?? 0;
  const payablePrice = Math.max(0, finalPrice - couponDiscount);

  const applyCoupon = async (codeInput?: string) => {
    const code = (codeInput ?? couponCode).trim().toUpperCase();
    if (!code) return;
    if (appliedCoupon?.code === code) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const result = await quoteDiscountCode(code, finalPrice);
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

  // A coupon applied on the top-up page carries over here.
  const couponAutoAppliedRef = useRef(false);
  useEffect(() => {
    if (!initialCoupon || couponAutoAppliedRef.current || finalPrice <= 0) return;
    couponAutoAppliedRef.current = true;
    void applyCoupon(initialCoupon);
    // Runs once for the carried-over coupon; later price changes must
    // not re-validate silently.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCoupon, finalPrice]);

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setCouponCode("");
    setCouponError(null);
  };

  const [orderId, setOrderId] = useState<string | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<VerifyStatus>("unpaid");
  const [attemptNo, setAttemptNo] = useState(0);
  const [showWhatsappFallback, setShowWhatsappFallback] = useState(false);
  const [polling, setPolling] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState<string | null>(null);
  const [retryTrxId, setRetryTrxId] = useState("");
  const [retrySender, setRetrySender] = useState("");
  const [submittedAt, setSubmittedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);

  const pollingRef = useRef(false);
  const pollTimerRef = useRef<number | null>(null);

  /* --------------------------------------------------------------------- */
  /* Gateway selection                                                     */
  /* --------------------------------------------------------------------- */

  useEffect(() => {
    if (!gateways.length) return;
    setGatewayId((current) => {
      if (current && gateways.some((g) => g.id === current)) return current;
      const isGatewayId = initialMethod && gateways.some((g) => g.id === initialMethod);
      return isGatewayId ? (initialMethod as string) : gateways[0].id;
    });
  }, [gateways, initialMethod]);

  /* --------------------------------------------------------------------- */
  /* WhatsApp fallback contact                                              */
  /* --------------------------------------------------------------------- */

  // v9.2 — social_links-এ WhatsApp না থাকলে অ্যাডমিনের
  // support_whatsapp সেটিংস থেকে নম্বর নেয়; কোনোটাই না থাকলে
  // ফলব্যাক বোতাম দেখায় না (আগে শুধু social_links দেখত)।
  const supportWhatsapp = useSupportWhatsapp();
  useEffect(() => {
    if (!orderId) return;
    const fetchWhatsApp = async () => {
      const { data } = await supabase
        .from("social_links")
        .select("url")
        .eq("group_name", "primary")
        .eq("platform", "whatsapp")
        .eq("status", "active")
        .maybeSingle();
      if (data?.url) {
        const match = data.url.match(/(?:https?:\/\/)?wa\.me\/(\d+)/);
        if (match) {
          setWhatsappNumber(match[1]);
          return;
        }
      }
      const raw = supportWhatsapp.trim();
      if (!raw) return;
      const waMatch = raw.match(/wa\.me\/(\d+)/);
      const digits = waMatch?.[1] ?? raw.replace(/[^\d]/g, "");
      if (digits) setWhatsappNumber(digits);
    };
    void fetchWhatsApp();
  }, [orderId, supportWhatsapp]);

  /* --------------------------------------------------------------------- */
  /* Polling — exponential backoff                                         */
  /* --------------------------------------------------------------------- */

  const checkStatus = useCallback(async () => {
    if (!orderId || pollingRef.current) return;
    pollingRef.current = true;
    setPolling(true);
    try {
      const { data } = await supabase
        .from("payment_verification_logs")
        .select("status, attempt_no")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) {
        const nextStatus = data.status as VerifyStatus;
        const nextAttempt = data.attempt_no ?? 0;
        setVerifyStatus(nextStatus);
        setAttemptNo(nextAttempt);
        if (
          nextStatus === "verified" ||
          nextStatus === "manual_review" ||
          nextStatus === "duplicate"
        ) {
          setShowWhatsappFallback(false);
        } else if (nextAttempt >= 3) {
          setShowWhatsappFallback(true);
        }
      }
    } catch {
      // ignore poll errors
    } finally {
      setPolling(false);
      pollingRef.current = false;
    }
  }, [orderId]);

  useEffect(() => {
    if (!orderId || verifyStatus === "verified" || verifyStatus === "manual_review") {
      if (pollTimerRef.current) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }
    const tick = () => {
      checkStatus().finally(() => {
        if (pollTimerRef.current) return; // cancelled
        const delay = nextPollDelay(attemptNo);
        pollTimerRef.current = window.setTimeout(tick, delay);
      });
    };
    pollTimerRef.current = window.setTimeout(tick, nextPollDelay(attemptNo));
    return () => {
      if (pollTimerRef.current) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [orderId, verifyStatus, attemptNo, checkStatus]);

  /* --------------------------------------------------------------------- */
  /* Elapsed / countdown clocks                                            */
  /* --------------------------------------------------------------------- */

  useEffect(() => {
    if (!submittedAt) {
      setElapsedSec(0);
      return;
    }
    const tick = () =>
      setElapsedSec(Math.max(0, Math.floor((Date.now() - submittedAt) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [submittedAt]);

  // Show a soft 10-min countdown so the user knows when to escalate
  useEffect(() => {
    if (!submittedAt || verifyStatus === "verified") {
      setCountdownSec(null);
      return;
    }
    const total = 10 * 60; // 10 minutes
    const tick = () => {
      const remaining = Math.max(0, total - Math.floor((Date.now() - submittedAt) / 1000));
      setCountdownSec(remaining);
      if (remaining === 0) setShowWhatsappFallback(true);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [submittedAt, verifyStatus]);

  /* --------------------------------------------------------------------- */
  /* Helpers                                                               */
  /* --------------------------------------------------------------------- */

  const active = gateways.find((m) => m.id === gatewayId);

  const copy = (text: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => toast.success("কপি হয়েছে ✅"));
  };

  const handleNext = () => {
    if (step === 1 && !product) return toast.error(t("payment.errProduct"));
    if (step === 1 && outOfStock) return toast.error("এই প্রোডাক্টের স্টক শেষ হয়ে গেছে।");
    if (step === 2 && !active) return toast.error(t("topup.errMethod"));
    setStep((s) => (s + 1) as WizardStep);
  };

  const handleBack = () => setStep((s) => (s - 1) as WizardStep);

  const validateBeforeSubmit = useCallback((): string | null => {
    if (!link.trim()) return t("payment.errAccount");
    const cleanedSender = sender.replace(/[^\d+]/g, "");
    if (copyForGateway(active).expectsPhone && !isLikelyPhone(cleanedSender)) {
      return "প্রযোজ্য হলে একটি বৈধ মোবাইল নম্বর দিন (যেমন 01712345678)।";
    }
    if (!sender.trim() && !copyForGateway(active).expectsPhone) {
      return t("payment.errSender");
    }
    const cleanedTrx = normalizeTrxId(trxId);
    if (!isLikelyTrxId(cleanedTrx)) return t("payment.errTrx");
    return null;
  }, [active, sender, trxId, link, t]);

  const handleSubmitOrder = async () => {
    if (!user) {
      toast.error(t("payment.errLogin"));
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
      return;
    }
    if (!product || !selected || !active) return;
    if (outOfStock) return toast.error("এই প্রোডাক্টের স্টক শেষ হয়ে গেছে।");

    const validationError = validateBeforeSubmit();
    if (validationError) return toast.error(validationError);

    setLoading(true);
    const cleanedTrx = normalizeTrxId(trxId);
    const cleanedSender = sender.trim();

    // Server-side order creation: the database looks the real price up in `products` and fixes
    // status / payment_status itself. Nothing price-related is sent from the browser.
    let created: Awaited<ReturnType<typeof createUserOrder>>;
    try {
      created = await createUserOrder({
        productSlug: product.slug,
        packageLabel: selected.label,
        accountLink: link.trim(),
        paymentMethod: `${isInstant ? "Instant Pay • " : ""}${active.name} • ${cleanedSender || "n/a"} • TrxID: ${cleanedTrx}`,
        trxId: cleanedTrx,
        couponCode: appliedCoupon?.source === "coupon" ? appliedCoupon.code : undefined,
        // v9.3 — redeem discount: only a redeem-sourced code goes here;
        // the server re-validates it and records the redemption.
        redeemCode: appliedCoupon?.source === "redeem" ? appliedCoupon.code : undefined,
      });
    } catch (e) {
      setLoading(false);
      // The server re-validates the coupon; if it expired between the
      // quote and the order, drop it so the next attempt is clean.
      if ((e as { code?: string })?.code === "invalid_coupon" || (e as { code?: string })?.code === "invalid_redeem" || (e as { code?: string })?.code === "already_redeemed") setAppliedCoupon(null);
      return toast.error(e instanceof Error ? e.message : "Could not create the order.");
    }
    setLoading(false);

    setOrderId(created.orderId);
    setRetryTrxId(cleanedTrx);
    setRetrySender(cleanedSender);
    setSubmittedAt(Date.now());
    setVerifyStatus("pending");
    setAttemptNo(0);
    setShowWhatsappFallback(false);

    void notifyOrderTelegram({
      data: { orderId: created.orderId },
    }).catch(() => {});
    toast.success(t("payment.successTitle"), {
      description: t("payment.successDesc"),
      duration: 8000,
    });
  };

  const handleSubmitTrxId = async () => {
    if (!orderId || !user) return;
    const cleanedTrx = normalizeTrxId(retryTrxId);
    if (!isLikelyTrxId(cleanedTrx)) return toast.error(t("payment.errTrx"));

    setLoading(true);
    try {
      const res = await fetch(apiUrl("/api/payments/submit-transaction-id"), {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token
            ? { Authorization: `Bearer ${session.access_token}` }
            : {}),
        },
        body: JSON.stringify({
          orderId,
          trxId: cleanedTrx,
          sender: (retrySender || sender).trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        return toast.error(data.error || "Failed to submit transaction ID");
      }
      setAttemptNo(data.attemptNo ?? 0);
      setVerifyStatus(data.status);
      setShowWhatsappFallback(Boolean(data.showWhatsappFallback));
      setRetryTrxId(cleanedTrx);
      if (data.status === "verified") {
        toast.success("পেমেন্ট যাচাই সম্পন্ন হয়েছে ✅");
      } else if (data.status === "manual_review") {
        toast.info("টাকার পরিমাণ মিলছে না — আমাদের টিম ম্যানুয়ালি যাচাই করবে।");
      } else if (data.status === "duplicate") {
        toast.error("এই TrxID আগেই ব্যবহার করা হয়েছে।");
      } else {
        toast.info(
          data.message || "TrxID পেয়েছি — পেমেন্ট SMS আসার অপেক্ষায় আছি।",
        );
      }
    } catch {
      toast.error("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // M-11 — এটা অর্ডার বাতিল করে না, শুধু গেটওয়ে ধাপে ফেরে (তৈরি হওয়া
  // pending অর্ডার DB-তে থাকে)। লেবেলেও সেটাই লেখা আছে।
  const handleCancelOrder = () => {
    setOrderId(null);
    setVerifyStatus("unpaid");
    setAttemptNo(0);
    setShowWhatsappFallback(false);
    setSubmittedAt(null);
    setRetryTrxId("");
    setRetrySender("");
    setStep(2);
  };

  /* --------------------------------------------------------------------- */
  /* Derived UI data                                                       */
  /* --------------------------------------------------------------------- */

  const gatewayCopy = useMemo(() => copyForGateway(active), [active]);

  const formatClock = (s: number) =>
    `${Math.floor(s / 60)
      .toString()
      .padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

  /* --------------------------------------------------------------------- */
  /* Render                                                                */
  /* --------------------------------------------------------------------- */

  // v4 — slug ছাড়া বা ভুল slug-এ এলে আর "not found" লেখা নয়: প্রোডাক্ট
  // বেছে নেওয়ার বন্ধুত্বপূর্ণ পেজ। লোড চললে লোডিং দেখায়।
  if (!product || !selected) {
    if (isLoading) {
      return (
        <div className="container mx-auto flex min-h-[50vh] max-w-md items-center justify-center px-4 py-10">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            {t("common.loading", { defaultValue: "Loading…" })}
          </p>
        </div>
      );
    }
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-8 pb-24 animate-in fade-in duration-300">
        <div className="rounded-3xl border border-border bg-card p-6 text-center shadow-[0_1px_2px_rgb(15_23_42/0.04)] sm:p-8">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#ED1C24]/10 text-red-700 dark:bg-red-500/15 dark:text-red-300">
            <ShoppingBag className="h-8 w-8" />
          </span>
          <h1 className="mt-4 text-2xl font-black tracking-tight">
            {slug ? "এই প্রোডাক্টটি পাওয়া যায়নি" : "কোনো প্রোডাক্ট নির্বাচন করা হয়নি"}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            পেমেন্ট করতে প্রথমে একটি প্রোডাক্ট বেছে নিন — নিচের তালিকা থেকে অথবা দোকান
            থেকে। প্রোডাক্ট বাছলেই পেমেন্টের ধাপগুলো দেখা যাবে।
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
              হোমে ফিরে যান
            </Link>
          </div>
        </div>

        {liveProducts.length > 0 && (
          <div className="mt-8">
            <h2 className="mb-3 text-lg font-black tracking-tight">জনপ্রিয় প্রোডাক্ট</h2>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4">
              {liveProducts.slice(0, 6).map((p) => (
                <ProductCard key={p.slug} product={p} />
              ))}
            </div>
          </div>
        )}
        {liveProducts.length === 0 && (
          <p className="mt-8 text-center text-sm text-muted-foreground">
            এখনো কোনো প্রোডাক্ট প্রকাশ করা হয়নি — অ্যাডমিন প্রোডাক্ট যোগ করলে এখানে
            দেখা যাবে।
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md px-3 py-4 pb-24 animate-in fade-in duration-300">
      {/* Header */}
      <div className="mb-3 flex items-center gap-2">
        <Link
          to="/topup/$slug"
          params={{ slug: product.slug }}
          aria-label={t("payment.backToOffer")}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border bg-card active:scale-90"
        >
          <ArrowLeft className="h-4 w-4 flip-rtl text-muted-foreground" />
        </Link>
        <h1 className="truncate text-base font-black tracking-tight">
          {t("payment.pageHeading", { defaultValue: "Payment verification" })}
        </h1>
        {orderId && (
          <span className="ml-auto rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-primary">
            #{orderId.slice(0, 6)}
          </span>
        )}
      </div>

      <StepIndicator step={step} labels={STEP_LABELS_BN} />

      {/* ============ STEP 1: account + amount ============ */}
      {step === 1 && (
        <div className="space-y-3 animate-in slide-in-from-right duration-300">
          <div className="flex items-center gap-3 rounded-2xl border bg-card p-3">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br ${product.gradient}`}
            >
              {product.image ? (
                <img
                  src={product.image}
                  alt={product.name}
                  className="h-8 w-8 object-contain"
                />
              ) : (
                <span className="text-xl">{product.icon}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold tracking-tight">
                {product.name}
              </div>
              <div className="truncate text-[11px] font-medium text-muted-foreground">
                {selected.label}
              </div>
              <div className="truncate text-[10px] text-muted-foreground">
                → {link}
              </div>
            </div>
          </div>

          {outOfStock && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-center">
              <p className="font-extrabold text-rose-800">এই প্রোডাক্টের স্টক শেষ</p>
              <p className="mt-1 text-xs text-rose-600">
                স্টক আসা মাত্র অর্ডার করা যাবে। সাপোর্টে জানতে WhatsApp করুন।
              </p>
            </div>
          )}

          <div className="rounded-2xl border bg-card p-4 text-center">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {t("common.total")}
            </div>
            {couponDiscount > 0 ? (
              <>
                <div className="text-lg font-bold text-muted-foreground line-through">
                  {money.amount(finalPrice)} {money.symbol}
                </div>
                <div className="text-sm font-bold text-emerald-700">
                  {appliedCoupon?.source === "redeem" ? "রিডিম ছাড়" : "কুপন ছাড়"}: −{money.amount(couponDiscount)} {money.symbol}
                </div>
              </>
            ) : null}
            <div className="text-3xl font-black text-primary">
              {money.amount(payablePrice)}{" "}
              <span className="text-base font-bold">{money.symbol}</span>
            </div>
            {isInstant && (
              <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                <Sparkles className="h-3 w-3" /> Instant Pay
              </div>
            )}
          </div>

          {/* I5: coupon / redeem code */}
          <div className="rounded-2xl border bg-card p-4">
            {appliedCoupon ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-emerald-700">
                  {appliedCoupon.source === "redeem" ? "রিডিম ছাড়" : "কুপন"} {appliedCoupon.code} প্রয়োগ হয়েছে ✅
                </span>
                <button
                  onClick={removeCoupon}
                  className="text-xs font-bold text-muted-foreground hover:text-rose-600"
                >
                  সরান
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <Label className="ms-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  কুপন / রিডিম কোড (যদি থাকে)
                </Label>
                <div className="flex gap-2">
                  <Input
                    value={couponCode}
                    onChange={(e) => {
                      setCouponCode(e.target.value.toUpperCase());
                      setCouponError(null);
                    }}
                    placeholder="যেমন SAVE10"
                    className="h-11 rounded-xl border bg-background font-mono text-sm font-semibold tracking-wider"
                    autoCapitalize="characters"
                    spellCheck={false}
                  />
                  <Button
                    onClick={() => void applyCoupon()}
                    disabled={couponLoading || !couponCode.trim()}
                    variant="outline"
                    className="h-11 shrink-0 rounded-xl font-bold"
                  >
                    {couponLoading ? "যাচাই…" : "প্রয়োগ"}
                  </Button>
                </div>
                {couponError && (
                  <p className="text-xs font-medium text-rose-600">{couponError}</p>
                )}
              </div>
            )}
          </div>

          <Button
            onClick={handleNext}
            disabled={outOfStock}
            className="h-12 w-full rounded-xl text-base font-extrabold"
          >
            পরবর্তী ধাপ
          </Button>
        </div>
      )}

      {/* ============ STEP 2: gateway select ============ */}
      {step === 2 && (
        <div className="space-y-4 animate-in slide-in-from-right duration-300">
          <h2 className="text-center font-display text-2xl font-extrabold tracking-tight text-primary">
            Secure Payment
          </h2>
          <div className="rounded-xl bg-primary px-4 py-3 text-center text-sm font-extrabold text-primary-foreground">
            মোবাইল ব্যাংকিং
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {gateways.map((m) => {
              const sel = m.id === gatewayId;
              return (
                <button
                  key={m.id}
                  onClick={() => setGatewayId(m.id)}
                  className={`group relative flex h-24 items-center justify-center rounded-2xl border bg-card p-3 transition-all active:scale-95 ${
                    sel
                      ? "border-primary ring-2 ring-primary"
                      : "hover:border-foreground/30"
                  }`}
                >
                  <div className="flex h-12 w-full items-center justify-center overflow-hidden">
                    <GatewayLogo gateway={m} />
                  </div>
                  <div className="absolute bottom-1.5 left-0 right-0 truncate px-2 text-center text-[10px] font-extrabold text-muted-foreground">
                    {m.name}
                  </div>
                  {sel && (
                    <CheckCircle2 className="absolute right-1.5 top-1.5 h-4 w-4 text-primary" />
                  )}
                </button>
              );
            })}
            {gatewaysLoading && (
              <div className="col-span-2 rounded-xl border p-3 text-center text-sm text-muted-foreground">
                {t("common.loading")}
              </div>
            )}
            {!gatewaysLoading && gatewaysError && (
              <div className="col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-center text-sm text-rose-700">
                পেমেন্ট মেথড লোড করা যায়নি: {gatewaysError}{" "}
                <button onClick={() => void refetchGateways()} className="font-bold underline">
                  আবার চেষ্টা করুন
                </button>
              </div>
            )}
            {!gatewaysLoading && !gatewaysError && gateways.length === 0 && (
              <div className="col-span-2 rounded-xl border p-3 text-center text-sm text-muted-foreground">
                {t("payment.noMethods")}
              </div>
            )}
          </div>

          {active && (
            <p className="text-center text-[11px] text-muted-foreground">
              {gatewayCopy.actionLabel} • {gatewayCopy.ussd || "অ্যাপ"}
            </p>
          )}

          <div className="flex gap-2">
            <Button
              onClick={handleBack}
              variant="outline"
              className="h-12 flex-1 rounded-xl font-bold"
            >
              আগের ধাপ
            </Button>
            <Button
              onClick={handleNext}
              disabled={!active || outOfStock}
              className="h-12 flex-[2] rounded-xl font-extrabold"
            >
              পে করুন {money.amount(payablePrice)} {money.symbol}
            </Button>
          </div>
        </div>
      )}

      {/* ============ STEP 3: send money + submit ============ */}
      {step === 3 && active && (
        <div className="space-y-3 animate-in slide-in-from-right duration-300">
          {/* Header strip */}
          <div className="flex items-center justify-between rounded-2xl border bg-card px-4 py-3">
            <div
              className={`flex h-12 w-16 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br p-1 ${gatewayGradient(
                active.type,
                active.name,
              )}`}
            >
              <GatewayLogo gateway={active} />
            </div>
            <div className="text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                {t("common.total")}
              </div>
              <div className="text-2xl font-black text-primary">
                {money.amount(payablePrice)}{" "}
                <span className="text-sm font-bold">{money.symbol}</span>
              </div>
            </div>
          </div>

          {/* Per-gateway instruction card */}
          <GatewayInstructionCard
            gateway={active}
            amount={money.amount(payablePrice)}
            symbol={money.symbol}
            extra={
              <ol className="mt-2 space-y-2 text-[13px] font-medium leading-snug">
                <li className="flex gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/90 text-[11px] font-extrabold text-black">
                    ১
                  </span>
                  {gatewayCopy.hasUssd
                    ? `${gatewayCopy.ussd} ডায়াল করুন অথবা ${active.name} অ্যাপে যান`
                    : `${active.name} অ্যাপ খুলুন`}
                </li>
                <li className="flex gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/90 text-[11px] font-extrabold text-black">
                    ২
                  </span>
                  <span>&quot;{gatewayCopy.actionLabel}&quot; ক্লিক করুন</span>
                </li>
                <li className="flex gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/90 text-[11px] font-extrabold text-black">
                    ৩
                  </span>
                  <span>উপরের প্রাপক নম্বর ও পরিমাণ বসান</span>
                </li>
                <li className="flex gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/90 text-[11px] font-extrabold text-black">
                    ৪
                  </span>
                  <span>PIN দিয়ে কনফার্ম করুন</span>
                </li>
                <li className="flex gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/90 text-[11px] font-extrabold text-black">
                    ৫
                  </span>
                  <span>কনফার্মেশন SMS থেকে TrxID নিচে দিন</span>
                </li>
              </ol>
            }
          />

          {/* Inputs */}
          <div className="rounded-2xl border bg-card p-4 space-y-4">
            <div className="space-y-2">
              <Label className="ms-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                ট্রানজেকশন আইডি
              </Label>
              <Input
                value={trxId}
                onChange={(e) => setTrxId(normalizeTrxId(e.target.value))}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData("text");
                  e.preventDefault();
                  setTrxId(normalizeTrxId(pasted));
                }}
                placeholder="TrxID (e.g. 9A7B6C5D)"
                className="h-12 rounded-xl border bg-background text-base font-semibold tracking-wider"
                inputMode="text"
                autoCapitalize="characters"
                spellCheck={false}
              />
              <p className="text-[10px] font-medium text-muted-foreground">
                {gatewayCopy.trxHint}
              </p>
            </div>

            <div className="space-y-2">
              <Label className="ms-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {gatewayCopy.expectsPhone
                  ? "প্রাপক নম্বর (আপনার মোবাইল নম্বর)"
                  : "আপনার একাউন্ট / রেফারেন্স"}
              </Label>
              <Input
                value={sender}
                onChange={(e) => setSender(e.target.value)}
                placeholder={
                  gatewayCopy.expectsPhone ? "01712345678" : "Account / Reference"
                }
                className="h-12 rounded-xl border bg-background text-base font-semibold tracking-wider"
                inputMode={gatewayCopy.expectsPhone ? "tel" : "text"}
              />
            </div>
          </div>

          {/* Buttons */}
          <div className="flex gap-2">
            <Button
              onClick={handleBack}
              variant="outline"
              className="h-12 flex-1 rounded-xl font-bold"
            >
              আগের ধাপ
            </Button>
            <Button
              onClick={handleSubmitOrder}
              disabled={loading}
              className={`h-12 flex-[2] gap-2 rounded-xl font-extrabold ${gatewayButtonTone(
                active.type,
                active.name,
              )}`}
            >
              <CheckCircle2 className="h-4 w-4" />
              {loading ? "ভেরিফাই হচ্ছে..." : "VERIFY"}
            </Button>
          </div>

          <PaymentTrustBanner />
        </div>
      )}

      {/* ============ POST-SUBMIT: status banner + retry ============ */}
      {orderId && step === 3 && (
        <div className="mt-4 space-y-3 animate-in slide-in-from-bottom duration-300">
          <div className="rounded-2xl border bg-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold tracking-tight">
                Payment Verification
              </h2>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                  <Clock className="h-3 w-3" /> {formatClock(elapsedSec)}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  Attempt #{attemptNo}/3
                </span>
              </div>
            </div>

            {/* Status banners */}
            {verifyStatus === "verified" && (
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-center">
                <CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-emerald-600" />
                <p className="font-extrabold text-emerald-800">
                  পেমেন্ট যাচাই সম্পন্ন হয়েছে ✅
                </p>
                <p className="mt-1 text-xs text-emerald-600">
                  আপনার অর্ডার প্রসেস হচ্ছে।
                </p>
                <Link
                  to="/orders"
                  className="mt-3 inline-block rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  অর্ডার দেখুন →
                </Link>
              </div>
            )}

            {verifyStatus === "manual_review" && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-center">
                <AlertCircle className="mx-auto mb-2 h-10 w-10 text-amber-600" />
                <p className="font-extrabold text-amber-800">
                  ম্যানুয়াল যাচাই প্রয়োজন
                </p>
                <p className="mt-1 text-xs text-amber-600">
                  টাকার পরিমাণ মিলছে না — আমাদের টিম শিঘ্রই যাচাই করবে।
                </p>
              </div>
            )}

            {verifyStatus === "duplicate" && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-center">
                <AlertCircle className="mx-auto mb-2 h-10 w-10 text-rose-600" />
                <p className="font-extrabold text-rose-800">
                  এই TrxID আগেই ব্যবহার করা হয়েছে
                </p>
                <p className="mt-1 text-xs text-rose-600">
                  অনুগ্রহ করে সঠিক TrxID দিন।
                </p>
              </div>
            )}

            {(verifyStatus === "pending" ||
              verifyStatus === "unpaid" ||
              verifyStatus === "failed") && (
              <div className="space-y-4">
                <div className="flex items-start gap-3 rounded-2xl bg-red-50 border border-red-200 p-4 dark:bg-red-950/30 dark:border-red-800/50">
                  <RefreshCw
                    className={`mt-0.5 h-5 w-5 text-[#ED1C24] ${
                      polling ? "animate-spin" : ""
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-red-800 dark:text-red-200">
                      TrxID Submit করুন
                    </p>
                    <p className="mt-0.5 text-[11px] text-red-700 dark:text-red-300">
                      পেমেন্ট করার পর আপনার মোবাইল থেকে পাওয়া TrxID দিন।
                      {countdownSec !== null && countdownSec > 0 && (
                        <>
                          {" "}
                          <strong>{formatClock(countdownSec)}</strong> এর মধ্যে
                          স্বয়ংক্রিয়ভাবে মিলিয়ে দেখা হবে।
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label className="ms-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Transaction ID
                    </Label>
                    <Input
                      value={retryTrxId}
                      onChange={(e) =>
                        setRetryTrxId(normalizeTrxId(e.target.value))
                      }
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData("text");
                        e.preventDefault();
                        setRetryTrxId(normalizeTrxId(pasted));
                      }}
                      placeholder="e.g. 9A7B6C5D"
                      className="h-12 rounded-xl border bg-background font-mono text-base font-semibold tracking-wider"
                      disabled={loading}
                      autoCapitalize="characters"
                      spellCheck={false}
                    />
                  </div>

                  {active && copyForGateway(active).expectsPhone && (
                    <div className="space-y-2">
                      <Label className="ms-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Sender Mobile (যদি আলাদা হয়)
                      </Label>
                      <Input
                        value={retrySender}
                        onChange={(e) => setRetrySender(e.target.value)}
                        placeholder="01712345678"
                        className="h-12 rounded-xl border bg-background text-base font-semibold tracking-wider"
                        inputMode="tel"
                        disabled={loading}
                      />
                    </div>
                  )}
                </div>

                <Button
                  onClick={handleSubmitTrxId}
                  disabled={
                    loading ||
                    !isLikelyTrxId(retryTrxId) ||
                    (active &&
                      copyForGateway(active).expectsPhone &&
                      !!retrySender.trim() &&
                      !isLikelyPhone(retrySender))
                  }
                  className={`h-12 w-full gap-2 rounded-xl font-extrabold ${gatewayButtonTone(
                    active?.type,
                    active?.name,
                  )}`}
                >
                  {loading ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" /> Submitting...
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-4 w-4" /> Submit TrxID
                    </>
                  )}
                </Button>

                <div className="flex items-center justify-between gap-2">
                  <button
                    onClick={() => checkStatus()}
                    disabled={polling}
                    className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${polling ? "animate-spin" : ""}`}
                    />
                    {polling ? "Checking…" : "Check now"}
                  </button>
                  <button
                    onClick={handleCancelOrder}
                    className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground hover:text-rose-600"
                  >
                    <X className="h-3 w-3" /> গেটওয়ে বদলান (অর্ডার বাতিল হয় না)
                  </button>
                </div>
              </div>
            )}

            {showWhatsappFallback && whatsappNumber && (
              <div className="mt-4 rounded-2xl bg-green-50 border border-green-200 p-4">
                <p className="mb-2 text-sm font-extrabold text-green-800">
                  যাচাই করা যায়নি? WhatsApp এ যোগাযোগ করুন
                </p>
                <a
                  href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
                    `Hello, I need help with order verification. Order ID: ${orderId}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-green-600 px-4 py-2 text-sm font-bold text-white hover:bg-green-700"
                >
                  <MessageCircle className="h-4 w-4" /> WhatsApp Support
                </a>
              </div>
            )}
          </div>

          <div className="text-center">
            <Link
              to="/orders"
              className="text-xs text-muted-foreground underline"
            >
              View all orders
            </Link>
          </div>
        </div>
      )}

      <p className="mt-6 text-center text-xs text-muted-foreground">
        {t("payment.adminNote")}
      </p>
    </div>
  );
}
