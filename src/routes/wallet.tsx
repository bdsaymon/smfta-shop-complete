import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useMoney } from "@/lib/country";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/lib/db";
import { notifyOrderTelegram } from "@/lib/telegram-notify.functions";
import { createWalletTopup } from "@/lib/orders-api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { useWalletTutorialVideo } from "@/lib/price";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  History,
  PlayCircle,
  RefreshCw,
} from "lucide-react";
import {
  GatewayLogo,
  gatewayButtonTone,
  PaymentTrustBanner,
  copyForGateway,
  normalizeTrxId,
  isLikelyTrxId,
  isLikelyPhone,
  GatewayInstructionCard,
} from "@/components/site/GatewayVisuals";
import { usePaymentGateways } from "@/hooks/use-payment-gateways";
import { siteUrl } from "@/lib/site-url";

/** Turn any YouTube URL/ID into a privacy-friendly embed URL. */
function toEmbedUrl(raw: string) {
  const v = raw.trim();
  if (!v) return "";
  if (v.includes("/embed/")) return v;
  const m = v.match(/(?:youtu\.be\/|[?&]v=)([\w-]{6,})/);
  const id = m?.[1] ?? (/^[\w-]{6,}$/.test(v) ? v : "");
  return id ? `https://www.youtube-nocookie.com/embed/${id}` : "";
}

const PRESET_AMOUNTS = [100, 200, 500, 1000, 2000];

export const Route = createFileRoute("/wallet")({
  head: () => ({
    meta: [
      { title: "Add Money — SMFTA SHOP" },
      {
        name: "description",
        content:
          "Top up your SMFTA SHOP wallet balance using bKash, Nagad, or Rocket and pay instantly for gaming top-ups and subscriptions.",
      },
      { property: "og:title", content: "Add Money — SMFTA SHOP" },
      {
        property: "og:description",
        content: "Add balance to your SMFTA SHOP wallet with bKash, Nagad, or Rocket.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/wallet") },
      { name: "robots", content: "noindex" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/wallet") }],
  }),
  component: WalletPage,
});

type RecentTopup = {
  id: string;
  amount: number;
  method: string;
  status: string;
  note: string | null;
  created_at: string;
};

const PENDING_GRACE_MS = 30 * 60 * 1000;

function topupStatus(r: RecentTopup, now: number) {
  if (r.status === "approved" || r.status === "verified") {
    return { cls: "text-emerald-700", text: "যোগ হয়েছে" };
  }
  if (r.status === "manual_review") {
    return { cls: "text-amber-700", text: "ম্যানুয়াল যাচাই চলছে" };
  }
  if (r.status === "failed") {
    return { cls: "text-rose-600", text: r.note || "যাচাই ব্যর্থ" };
  }
  const waited = now - new Date(r.created_at).getTime();
  return waited > PENDING_GRACE_MS
    ? { cls: "text-rose-600", text: "যাচাই হয়নি — সাপোর্টে জানান" }
    : { cls: "text-amber-700", text: "SMS যাচাই চলছে…" };
}

function WalletPage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const money = useMoney();
  const [balance, setBalance] = useState<number | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [refreshingBalance, setRefreshingBalance] = useState(false);

  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("");
  const [sender, setSender] = useState("");
  const [trxId, setTrxId] = useState("");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [recent, setRecent] = useState<RecentTopup[]>([]);
  const [showTutorial, setShowTutorial] = useState(false);
  const [highValueWarning, setHighValueWarning] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    setNow(Date.now());
    try {
      const lastAmount = localStorage.getItem("wallet:lastAmount");
      const lastMethod = localStorage.getItem("wallet:lastMethod");
      const lastSender = localStorage.getItem("wallet:lastSender");
      if (lastAmount) setAmount(lastAmount);
      if (lastMethod) setMethod(lastMethod);
      if (lastSender) setSender(lastSender);
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const loadWallet = useCallback(async () => {
    if (!user) return;
    const [{ data: profile, error: profileError }, { data: topups }] = await Promise.all([
      supabase.from("profiles").select("balance").eq("id", user.id).maybeSingle(),
      (supabase as any)
        .from("wallet_topups")
        .select("id, amount, method, status, note, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);
    if (profileError) {
      setBalanceError(profileError.message);
      setBalance(null);
    } else {
      setBalanceError(null);
      setBalance(Number(profile?.balance ?? 0));
    }
    setRecent((topups ?? []) as RecentTopup[]);
    setNow(Date.now());
  }, [user]);

  const {
    gateways,
    loading: gatewaysLoading,
    error: gatewaysError,
    refetch: refetchGateways,
  } = usePaymentGateways();
  const tutorialEmbed = toEmbedUrl(useWalletTutorialVideo());

  useEffect(() => {
    if (gateways.length && !gateways.some((g) => g.id === method)) {
      setMethod(gateways[0].id);
    }
  }, [gateways, method]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
      return;
    }
    void loadWallet();
  }, [user, authLoading, navigate, loadWallet]);

  // Live updates when payment SMS matches or admin approves
  useEffect(() => {
    if (!user) return;
    const userId = user.id;
    const channel = supabase
      .channel(`wallet-live-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "wallet_topups", filter: `user_id=eq.${userId}` },
        (payload: any) => {
          const row = payload?.new as Partial<RecentTopup> | undefined;
          if (payload.eventType === "UPDATE" && row?.status === "approved") {
            toast.success("টাকা ওয়ালেটে যোগ হয়েছে।");
          } else if (payload.eventType === "UPDATE" && row?.status === "failed") {
            toast.error(row.note || "পেমেন্ট যাচাই ব্যর্থ হয়েছে।");
          } else if (payload.eventType === "UPDATE" && row?.status === "manual_review") {
            toast.info("আমাদের টিম ম্যানুয়ালি যাচাই করবে।");
          }
          void loadWallet();
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${userId}` },
        () => void loadWallet(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, loadWallet]);

  useEffect(() => {
    if (!recent.some((r) => r.status === "pending")) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      void loadWallet();
    }, 8000);
    return () => clearInterval(timer);
  }, [recent, loadWallet]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (amount) localStorage.setItem("wallet:lastAmount", amount);
  }, [amount]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (method) localStorage.setItem("wallet:lastMethod", method);
  }, [method]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (sender) localStorage.setItem("wallet:lastSender", sender);
  }, [sender]);

  useEffect(() => {
    const v = Number(amount);
    setHighValueWarning(Number.isFinite(v) && v > 10000);
  }, [amount]);

  const handleRefreshBalance = async () => {
    setRefreshingBalance(true);
    await loadWallet();
    setRefreshingBalance(false);
    toast.success("ব্যালেন্স আপডেট হয়েছে।");
  };

  const submit = useCallback(async () => {
    const amt = Number(amount);
    const taka = money.toStored(amt);
    if (!amt || taka < 50) return toast.error(t("wallet.errMin"));
    if (!method) return toast.error(t("wallet.errMethod"));

    const activeMethod = gateways.find((x) => x.id === method);
    if (!activeMethod) return toast.error(t("wallet.errMethod"));

    const cleanedTrx = normalizeTrxId(trxId);
    if (!isLikelyTrxId(cleanedTrx)) return toast.error(t("wallet.errTrx"));

    const gwCopy = copyForGateway(activeMethod);
    if (gwCopy.expectsPhone && !isLikelyPhone(sender)) {
      return toast.error("আপনার বৈধ মোবাইল নম্বর দিন।");
    }
    if (!gwCopy.expectsPhone && !sender.trim()) {
      return toast.error("আপনার অ্যাকাউন্ট / রেফারেন্স দিন।");
    }

    if (!user) return;
    setLoading(true);
    const cleanedSender = sender.trim();
    let result: Awaited<ReturnType<typeof createWalletTopup>>;
    try {
      result = await createWalletTopup({
        amount: taka,
        method: activeMethod.name,
        sender: cleanedSender,
        trxId: cleanedTrx,
      });
    } catch (e) {
      setLoading(false);
      return toast.error(e instanceof Error ? e.message : "Could not submit the request.");
    }
    setLoading(false);

    void notifyOrderTelegram({ data: { orderId: result.orderId } }).catch(() => {});
    if (result.status === "approved") {
      toast.success("টাকা ওয়ালেটে যোগ হয়েছে।");
    } else if (result.status === "manual_review") {
      toast.info("তথ্য পুরোপুরি মেলেনি — আমাদের টিম ম্যানুয়ালি যাচাই করবে।");
    } else if (result.status === "failed") {
      toast.error("পেমেন্ট যাচাই ব্যর্থ হয়েছে। TrxID আগেই ব্যবহার হয়েছে।");
    } else {
      toast.success(t("wallet.requestSubmitted"), {
        description: "পেমেন্ট SMS আসা মাত্র টাকা স্বয়ংক্রিয়ভাবে যোগ হবে।",
      });
    }
    setTrxId("");
    setStep(1);
    void loadWallet();
  }, [amount, method, sender, trxId, money, gateways, t, user, loadWallet]);

  if (authLoading) {
    return (
      <div className="mx-auto max-w-[560px] px-4 py-6 pb-20 md:pb-12">
        <div className="space-y-4" aria-busy="true" aria-live="polite">
          <Skeleton className="h-9 w-44" />
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  const activeMethod = gateways.find((m) => m.id === method);
  const amt = Number(amount);
  const amtInStored = money.toStored(amt);
  const canProceed = Boolean(amt && amtInStored >= 50 && activeMethod);

  const goStep2 = () => {
    if (!amt || amtInStored < 50) return toast.error(t("wallet.errMin"));
    if (!activeMethod) return toast.error(t("wallet.errMethod"));
    setStep(2);
  };

  return (
    <div className="mx-auto max-w-[560px] px-4 py-6 pb-20 md:pb-12">
      {/* Header */}
      <div className="mb-5 flex items-center gap-3">
        <button
          type="button"
          onClick={() => (step === 2 ? setStep(1) : navigate({ to: "/profile" }))}
          aria-label="Back"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E5E7EB] bg-white text-[#4B5563] transition hover:text-[#1E1B4B]"
        >
          <ArrowLeft className="h-4 w-4 flip-rtl" />
        </button>
        <div>
          <h1 className="text-xl font-black tracking-tight text-[#1E1B4B] sm:text-2xl">
            টাকা যোগ করুন (Add Money)
          </h1>
          <p className="text-xs text-[#6B7280]">
            ওয়ালেটে ব্যালেন্স যোগ করে যেকোনো সময় দ্রুত অর্ডার করুন
          </p>
        </div>
      </div>

      {/* Clear 2-Step Progress Bar */}
      <div className="mb-5 grid grid-cols-2 gap-2" aria-label="Add money steps">
        <div
          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${
            step === 1
              ? "border-[#1E1B4B] bg-[#EEF2FF]/60 text-[#1E1B4B]"
              : "border-[#E5E7EB] bg-white text-emerald-700"
          }`}
        >
          <span
            className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-black ${
              step === 1 ? "bg-[#1E1B4B] text-white" : "bg-emerald-600 text-white"
            }`}
          >
            {step === 2 ? "✓" : "১"}
          </span>
          <span className="truncate">পরিমাণ ও মাধ্যম</span>
        </div>
        <div
          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${
            step === 2
              ? "border-[#1E1B4B] bg-[#EEF2FF]/60 text-[#1E1B4B]"
              : "border-[#E5E7EB] bg-white text-[#6B7280]"
          }`}
        >
          <span
            className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-black ${
              step === 2 ? "bg-[#1E1B4B] text-white" : "bg-[#E5E7EB] text-[#4B5563]"
            }`}
          >
            ২
          </span>
          <span className="truncate">টাকা পাঠান ও যাচাই</span>
        </div>
      </div>

      {/* ============ STEP 1: Amount + Payment Method ============ */}
      {step === 1 && (
        <div className="space-y-4">
          {/* Current Balance Strip */}
          <div className="flex items-center justify-between rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3.5">
            <div>
              <div className="text-[11px] font-semibold text-[#6B7280]">বর্তমান ব্যালেন্স</div>
              {balanceError ? (
                <button
                  type="button"
                  onClick={() => void loadWallet()}
                  className="text-xs font-bold text-rose-600 hover:underline"
                >
                  লোড করা যায়নি — আবার চেষ্টা করুন
                </button>
              ) : balance === null ? (
                <div className="text-sm font-bold text-[#6B7280]">লোড হচ্ছে…</div>
              ) : (
                <div className="text-xl font-black tabular-nums text-[#1E1B4B]">
                  {money.amount(balance)} {money.symbol}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleRefreshBalance()}
              aria-label="ব্যালেন্স আপডেট করুন"
              className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5E7EB] text-[#4B5563] transition hover:bg-[#F8F9FB] hover:text-[#1E1B4B]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingBalance ? "animate-spin" : ""}`} />
            </button>
          </div>

          {/* Amount + Direct Payment Gateway Selection */}
          <div className="space-y-5 rounded-2xl border border-[#E5E7EB] bg-white p-5">
            {/* Amount input */}
            <div>
              <div className="mb-1.5 flex items-baseline justify-between">
                <Label htmlFor="wallet-amount" className="text-sm font-bold text-[#1E1B4B]">
                  কত টাকা যোগ করবেন?
                </Label>
                <span className="text-[11px] font-medium text-[#6B7280]">সর্বনিম্ন ৫০ {money.symbol}</span>
              </div>
              <div className="relative">
                <Input
                  id="wallet-amount"
                  type="number"
                  min={50}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="যেমন: 500"
                  className="h-12 rounded-xl border-[#D1D5DB] bg-white pe-14 text-lg font-bold tabular-nums"
                  inputMode="numeric"
                />
                <span className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-xs font-bold text-[#6B7280]">
                  {money.symbol}
                </span>
              </div>

              {/* Quick preset amount buttons */}
              <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                {PRESET_AMOUNTS.map((val) => {
                  const selected = Number(amount) === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAmount(String(val))}
                      className={`h-9 rounded-lg border text-xs font-bold tabular-nums transition ${
                        selected
                          ? "border-[#1E1B4B] bg-[#1E1B4B] text-white"
                          : "border-[#E5E7EB] bg-[#F8F9FB] text-[#374151] hover:border-[#1E1B4B]/40"
                      }`}
                    >
                      ৳{val}
                    </button>
                  );
                })}
              </div>

              {highValueWarning && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-amber-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p className="text-xs leading-snug font-medium">
                    ১০,০০০ টাকার বেশি টপ-আপের জন্য WhatsApp-এ যোগাযোগ করলে দ্রুত প্রসেস হবে।
                  </p>
                </div>
              )}
            </div>

            {/* Direct Payment Method Picker */}
            <div className="border-t border-[#F3F4F6] pt-4">
              <div className="mb-2.5 text-sm font-bold text-[#1E1B4B]">
                পেমেন্ট মাধ্যম বেছে নিন
              </div>

              {gatewaysLoading ? (
                <div className="rounded-xl border border-[#E5E7EB] p-4 text-center text-xs text-[#6B7280]">
                  পেমেন্ট মাধ্যম লোড হচ্ছে…
                </div>
              ) : gatewaysError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-center text-xs text-rose-700">
                  পেমেন্ট মাধ্যম লোড করা যায়নি।{" "}
                  <button
                    type="button"
                    onClick={() => void refetchGateways()}
                    className="font-bold underline"
                  >
                    আবার চেষ্টা করুন
                  </button>
                </div>
              ) : gateways.length === 0 ? (
                <div className="rounded-xl border border-[#E5E7EB] p-4 text-center text-xs text-[#6B7280]">
                  এই মুহূর্তে কোনো পেমেন্ট মাধ্যম চালু নেই।
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {gateways.map((m) => {
                    const selected = method === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMethod(m.id)}
                        aria-pressed={selected}
                        className={`relative flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                          selected
                            ? "border-[#1E1B4B] bg-[#EEF2FF]/50 ring-1 ring-[#1E1B4B]"
                            : "border-[#E5E7EB] bg-white hover:border-[#9CA3AF]"
                        }`}
                      >
                        <div className="flex h-10 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#F3F4F6] bg-white p-1">
                          <GatewayLogo gateway={m} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold text-[#1E1B4B]">{m.name}</div>
                          <div className="truncate text-[11px] text-[#6B7280]">
                            {copyForGateway(m).actionLabel}
                          </div>
                        </div>
                        {selected && (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1E1B4B]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <Button
              type="button"
              onClick={goStep2}
              disabled={!canProceed}
              className="h-12 w-full gap-2 rounded-xl bg-[#1E1B4B] text-sm font-bold text-white hover:bg-[#312E81] disabled:opacity-50"
            >
              <span>
                {amt && amtInStored >= 50
                  ? `পরবর্তী ধাপ — ${money.amount(amt)} ${money.symbol}`
                  : "পরবর্তী ধাপে যান"}
              </span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>

          {/* Tutorial Video — ONLY rendered when a real tutorial URL is configured */}
          {tutorialEmbed && (
            <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white">
              <div className="flex items-center justify-between border-b border-[#F3F4F6] px-4 py-3">
                <div className="flex items-center gap-2">
                  <PlayCircle className="h-4 w-4 text-[#1E1B4B]" />
                  <h2 className="text-sm font-bold text-[#1E1B4B]">কীভাবে টাকা যোগ করবেন</h2>
                </div>
                {!showTutorial && (
                  <button
                    type="button"
                    onClick={() => setShowTutorial(true)}
                    className="text-xs font-bold text-[#4F46E5] hover:underline"
                  >
                    ভিডিও দেখুন
                  </button>
                )}
              </div>
              {showTutorial && (
                <div className="aspect-video w-full bg-slate-100">
                  <iframe
                    src={tutorialEmbed}
                    title="How to add money tutorial"
                    loading="lazy"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture"
                    allowFullScreen
                    className="h-full w-full border-0"
                  />
                </div>
              )}
            </div>
          )}

          {/* Recent top-ups */}
          {recent.length > 0 && (
            <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white">
              <div className="flex items-center gap-2 border-b border-[#F3F4F6] px-4 py-3">
                <History className="h-4 w-4 text-[#1E1B4B]" />
                <h2 className="text-sm font-bold text-[#1E1B4B]">সাম্প্রতিক অ্যাড মানি</h2>
              </div>
              <ul className="divide-y divide-[#F3F4F6] px-4">
                {recent.map((r) => {
                  const st = topupStatus(r, now);
                  return (
                    <li key={r.id} className="flex items-center justify-between gap-3 py-3 text-xs sm:text-sm">
                      <div className="min-w-0">
                        <div className="truncate font-bold text-[#111827]">{r.method}</div>
                        <div className="text-[11px] text-[#6B7280] tabular-nums">
                          {new Date(r.created_at).toLocaleDateString("en-GB")}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-bold tabular-nums text-[#1E1B4B]">
                          +{money.amount(Number(r.amount))} {money.symbol}
                        </div>
                        <div className={`text-[11px] font-semibold ${st.cls}`}>{st.text}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* ============ STEP 2: Send Money Instructions + TrxID Verification ============ */}
      {step === 2 && activeMethod && (
        <div className="space-y-4">
          {/* Compact selected summary */}
          <div className="flex items-center justify-between rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#F3F4F6] bg-white p-1">
                <GatewayLogo gateway={activeMethod} />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#6B7280]">{activeMethod.name}</div>
                <div className="text-lg font-black tabular-nums text-[#1E1B4B]">
                  {money.amount(amt)} {money.symbol}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-xs font-bold text-[#374151] transition hover:bg-[#F8F9FB] hover:text-[#1E1B4B]"
            >
              পরিবর্তন করুন
            </button>
          </div>

          {/* Gateway Send Money Instructions */}
          <GatewayInstructionCard
            gateway={activeMethod}
            amount={money.amount(amt)}
            symbol={money.symbol}
            extra={
              <ol className="mt-2 space-y-2 text-[13px] font-medium leading-snug">
                <li className="flex gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/90 text-[11px] font-extrabold text-black">
                    ১
                  </span>
                  <span>
                    {copyForGateway(activeMethod).hasUssd
                      ? `${copyForGateway(activeMethod).ussd} ডায়াল করুন অথবা ${activeMethod.name} অ্যাপ খুলুন`
                      : `${activeMethod.name} অ্যাপ খুলুন`}
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/90 text-[11px] font-extrabold text-black">
                    ২
                  </span>
                  <span>
                    &quot;{copyForGateway(activeMethod).actionLabel}&quot; বেছে নিয়ে উপরের প্রাপক
                    নম্বরে {money.amount(amt)} {money.symbol} পাঠান
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/90 text-[11px] font-extrabold text-black">
                    ৩
                  </span>
                  <span>কনফার্মেশন মেসেজ থেকে TrxID কপি করে নিচের ঘরে বসান</span>
                </li>
              </ol>
            }
          />

          {/* Verification Form */}
          <div className="space-y-4 rounded-2xl border border-[#E5E7EB] bg-white p-5">
            <div className="space-y-1.5">
              <Label
                htmlFor="wallet-sender"
                className="text-xs font-bold text-[#374151]"
              >
                {copyForGateway(activeMethod).expectsPhone
                  ? "আপনার মোবাইল নম্বর (যেটা থেকে টাকা পাঠিয়েছেন)"
                  : "আপনার অ্যাকাউন্ট / রেফারেন্স"}
              </Label>
              <Input
                id="wallet-sender"
                value={sender}
                onChange={(e) => setSender(e.target.value)}
                placeholder={
                  copyForGateway(activeMethod).expectsPhone ? "01712345678" : "Account / Reference"
                }
                className="h-11 rounded-xl border-[#D1D5DB] bg-white text-sm font-semibold tabular-nums"
                inputMode={copyForGateway(activeMethod).expectsPhone ? "tel" : "text"}
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="wallet-trxid"
                className="text-xs font-bold text-[#374151]"
              >
                {t("wallet.transactionId") || "Transaction ID (TrxID)"}
              </Label>
              <Input
                id="wallet-trxid"
                value={trxId}
                onChange={(e) => setTrxId(normalizeTrxId(e.target.value))}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData("text");
                  e.preventDefault();
                  setTrxId(normalizeTrxId(pasted));
                }}
                placeholder="যেমন: 9A7B6C5D"
                className="h-11 rounded-xl border-[#D1D5DB] bg-white font-mono text-sm font-semibold tracking-wider"
                autoCapitalize="characters"
                spellCheck={false}
              />
              <p className="text-[11px] text-[#6B7280]">
                {copyForGateway(activeMethod).trxHint}
              </p>
            </div>

            <Button
              type="button"
              onClick={submit}
              disabled={
                loading ||
                !isLikelyTrxId(trxId) ||
                (copyForGateway(activeMethod).expectsPhone && !isLikelyPhone(sender))
              }
              className={`h-12 w-full gap-2 rounded-xl text-sm font-bold ${gatewayButtonTone(
                activeMethod.type,
                activeMethod.name,
              )}`}
            >
              <CheckCircle2 className="h-4 w-4" />
              {loading ? t("common.processing") : "পেমেন্ট যাচাই করুন"}
            </Button>
          </div>

          <PaymentTrustBanner />
        </div>
      )}
    </div>
  );
}
