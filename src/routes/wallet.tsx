import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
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
  Wallet,
  Plus,
  ArrowLeft,
  CheckCircle2,
  PlayCircle,
  AlertCircle,
  ShieldCheck,
  History,
  Sparkles,
  Clock,
  XCircle,
} from "lucide-react";
import {
  GatewayLogo,
  gatewayInstructionTone,
  gatewayButtonTone,
  gatewayGradient,
  PaymentTrustBanner,
  detectGatewayKind,
  copyForGateway,
  normalizeTrxId,
  isLikelyTrxId,
  isLikelyPhone,
  GatewayInstructionCard,
} from "@/components/site/GatewayVisuals";
import {
  gatewayTone,
  usePaymentGateways,
  type PaymentGateway,
} from "@/hooks/use-payment-gateways";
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

const BN_DIGITS = ["১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export const Route = createFileRoute("/wallet")({
  head: () => ({
    meta: [
      { title: "Add Money — SMFTA SHOP" },
      {
        name: "description",
        content:
          "Top up your SMFTA SHOP wallet balance using bKash or Nagad and pay instantly for subscriptions and digital services.",
      },
      { property: "og:title", content: "Add Money — SMFTA SHOP" },
      {
        property: "og:description",
        content: "Add balance to your SMFTA SHOP wallet with bKash or Nagad.",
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

/** A top-up still "pending" after this long is shown as not verified (a late SMS can still settle it). */
const PENDING_GRACE_MS = 30 * 60 * 1000;

function topupBadge(r: RecentTopup, now: number) {
  if (r.status === "approved" || r.status === "verified") {
    return { tone: "ok" as const, text: "যোগ হয়েছে" };
  }
  if (r.status === "manual_review") {
    return { tone: "warn" as const, text: "ম্যানুয়াল যাচাই চলছে" };
  }
  if (r.status === "failed") {
    return { tone: "bad" as const, text: r.note || "যাচাই ব্যর্থ" };
  }
  const waited = now - new Date(r.created_at).getTime();
  return waited > PENDING_GRACE_MS
    ? { tone: "bad" as const, text: "যাচাই হয়নি — সাপোর্টে জানান" }
    : { tone: "wait" as const, text: "পেমেন্ট SMS যাচাই চলছে…" };
}

function WalletPage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const money = useMoney();
  const [balance, setBalance] = useState<number | null>(null);
  // M-7 — ব্যালেন্স লোড ফেল করলে ০ দেখিয়ে ভুল বোঝানো যাবে না।
  const [balanceError, setBalanceError] = useState<string | null>(null);

  // Persisted in localStorage so users don't have to re-type their number
  // (restored post-hydration in useEffect so SSR and client initial render match).
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("");
  const [sender, setSender] = useState("");
  const [trxId, setTrxId] = useState("");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(1);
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

  // Show every active gateway; the user can top up via any of them. The
  // bKash/Nagad filter is removed because not every Supabase project has those.
  const filteredGateways = gateways;

  useEffect(() => {
    if (filteredGateways.length && !method) {
      setMethod(filteredGateways[0].id);
    }
  }, [filteredGateways, method]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
      return;
    }
    void loadWallet();
  }, [user, authLoading, navigate, loadWallet]);

  // Live updates: when the payment SMS is matched on the server (or an admin approves),
  // the balance and the top-up status change here instantly — no refresh needed.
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
            toast.success("টাকা ওয়ালেটে যোগ হয়েছে ✅");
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

  // Safety net while something is pending: re-check every 8 seconds and keep "waited too long" fresh.
  useEffect(() => {
    if (!recent.some((r) => r.status === "pending")) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      void loadWallet();
    }, 8000);
    return () => clearInterval(timer);
  }, [recent, loadWallet]);

  // Persist amount/method/sender for the next visit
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

  // Warn user when amount > 10,000 BDT — common fraud amount
  useEffect(() => {
    const v = Number(amount);
    setHighValueWarning(Number.isFinite(v) && v > 10000);
  }, [amount]);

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
    // The server creates the request, matches it against the payment SMS received from the
    // Android gateway, and credits the wallet only on an exact TrxID + amount match.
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
      toast.success("টাকা ওয়ালেটে যোগ হয়েছে ✅");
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

  if (authLoading)
    return (
      <div className="min-h-screen bg-background px-4 py-6 pb-28">
        <div className="mx-auto max-w-[550px] space-y-5" aria-busy="true" aria-live="polite">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-[72px] w-full rounded-2xl" />
          <Skeleton className="h-[220px] w-full rounded-2xl" />
          <Skeleton className="h-[120px] w-full rounded-2xl" />
        </div>
      </div>
    );

  const activeMethod = filteredGateways.find((m) => m.id === method);
  const amt = Number(amount);
  const amtInStored = money.toStored(amt);
  const goStep2 = () => {
    if (!amt || amtInStored < 50) return toast.error(t("wallet.errMin"));
    setStep(2);
  };

  return (
    <div className="min-h-screen bg-background px-4 py-6 pb-28 animate-in fade-in duration-300">
      <div className="mx-auto max-w-[550px]">
        {/* Header — bold sans heading, like the reference Add Money page */}
        <div className="mb-5 flex items-center gap-3">
          <button
            onClick={() => (step > 1 ? setStep(step - 1) : navigate({ to: "/" }))}
            aria-label="Back"
            className="flex h-10 w-10 items-center justify-center rounded-xl border bg-card transition-transform active:scale-90"
          >
            <ArrowLeft className="h-5 w-5 flip-rtl text-muted-foreground" />
          </button>
          <h1 className="text-2xl font-extrabold tracking-tight">
            {t("wallet.title")}
          </h1>
        </div>

        {/* ============ STEP 1: amount + tutorial ============ */}
        {step === 1 && (
          <div className="space-y-5 animate-in slide-in-from-right duration-300">
            {/* M-7 — বর্তমান ব্যালেন্স (Supabase profiles.balance থেকে);
                না পেলে সৎভাবে "লোড করা যায়নি" দেখায়, ০ দেখিয়ে ভুল বোঝায় না। */}
            <div className="flex items-center justify-between rounded-2xl border bg-card px-5 py-4">
              <span className="text-sm font-bold text-foreground">বর্তমান ব্যালেন্স</span>
              {balanceError ? (
                <button
                  type="button"
                  onClick={() => void loadWallet()}
                  className="text-sm font-bold text-red-600 hover:underline"
                >
                  লোড করা যায়নি — আবার চেষ্টা করুন
                </button>
              ) : balance === null ? (
                <span className="text-sm font-bold text-muted-foreground">লোড হচ্ছে…</span>
              ) : (
                <span className="text-xl font-black text-[#111827]">
                  {money.amount(balance)} {money.symbol}
                </span>
              )}
            </div>

            <div className="rounded-2xl border bg-card p-5">
              <div className="mb-2 text-sm font-bold text-foreground">
                Amount
              </div>
              <div className="relative">
                <Input
                  type="number"
                  min={50}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="Enter amount"
                  className="h-14 rounded-xl border bg-background ps-4 text-xl font-bold"
                  inputMode="numeric"
                />
                <span className="absolute end-4 top-1/2 -translate-y-1/2 text-sm font-bold text-muted-foreground">
                  {money.symbol}
                </span>
              </div>

              {highValueWarning && (
                <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-amber-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p className="text-[11px] font-medium leading-snug">
                    ১০,০০০ টাকার বেশি টপ-আপের জন্য WhatsApp-এ যোগাযোগ করলে দ্রুত
                    প্রসেস হবে।
                  </p>
                </div>
              )}

              {/* v6 — Payment Gateway preview, like the reference Add Money page */}
              <div className="mt-4">
                <div className="mb-2 text-sm font-bold text-foreground">Payment Gateway</div>
                <div className="overflow-hidden rounded-2xl border-2 border-[#ED1C24] bg-white">
                  <div className="flex flex-col items-center gap-2 px-4 pb-3 pt-4">
                    <span className="text-[11px] font-black uppercase tracking-wide text-[#2563EB]">
                      Auto Payment
                    </span>
                    <span className="flex flex-wrap items-center justify-center gap-2">
                      {gatewaysLoading ? (
                        <span className="text-xs font-bold text-muted-foreground">
                          গেটওয়ে লোড হচ্ছে…
                        </span>
                      ) : gatewaysError ? (
                        <span className="text-xs font-bold text-red-600">
                          গেটওয়ে লোড করা যায়নি — নিচে আসল তালিকা দেখুন।
                        </span>
                      ) : filteredGateways.length === 0 ? (
                        <span className="text-xs font-bold text-muted-foreground">
                          এই মুহূর্তে কোনো পেমেন্ট মাধ্যম চালু নেই।
                        </span>
                      ) : (
                        filteredGateways.map((g) => (
                          <span
                            key={g.id}
                            className="rounded-md bg-[#FFE4E6] px-2.5 py-1 text-xs font-black text-[#E11D48]"
                          >
                            {g.name}
                          </span>
                        ))
                      )}
                    </span>
                  </div>
                  <div className="border-t border-[#F3F4F6] bg-[#F9FAFB] py-2.5 text-center text-sm font-bold text-[#111827]">
                    Instant Pay
                  </div>
                </div>
              </div>

              <Button
                onClick={goStep2}
                disabled={!amt || amtInStored < 50}
                className="mt-4 h-14 w-full rounded-xl bg-[#111827] text-base font-extrabold text-white hover:bg-black"
              >
                Add Money
              </Button>
            </div>

            {/* Tutorial — v6: always shown, like the reference Add Money page */}
            <div className="overflow-hidden rounded-2xl border bg-card">
              <div className="flex items-center gap-2 border-b p-4">
                <PlayCircle className="h-5 w-5 text-primary" />
                <h2 className="font-display text-base font-extrabold tracking-tight">
                  Tutorial
                </h2>
              </div>
              {showTutorial && tutorialEmbed ? (
                <div className="aspect-video w-full bg-muted">
                  <iframe
                    src={tutorialEmbed}
                    title="How to add money tutorial"
                    loading="lazy"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture"
                    allowFullScreen
                    className="h-full w-full border-0"
                  />
                </div>
              ) : (
                <div className="p-4">
                  <button
                    type="button"
                    onClick={() => {
                      if (tutorialEmbed) setShowTutorial(true);
                      else
                        toast.info(
                          "টিউটোরিয়াল ভিডিও এখনো যোগ করা হয়নি — সাহায্য লাগলে সাপোর্টে মেসেজ করুন।",
                        );
                    }}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#E5E7EB] bg-white text-sm font-bold text-[#111827] transition hover:border-[#ED1C24]/40 hover:text-[#ED1C24] active:scale-[0.98]"
                  >
                    <PlayCircle className="h-5 w-5" /> Play tutorial
                  </button>
                </div>
              )}
            </div>
            {/* Recent top-ups — plain white card (was inside the removed red banner) */}
            {recent.length > 0 && (
              <div className="overflow-hidden rounded-2xl border bg-card">
                <div className="flex items-center gap-2 border-b p-4">
                  <History className="h-5 w-5 text-primary" />
                  <h2 className="text-base font-extrabold tracking-tight">
                    সাম্প্রতিক টপ-আপ
                  </h2>
                </div>
                <ul className="divide-y divide-border px-4">
                  {recent.map((r) => {
                    const badge = topupBadge(r, now);
                    return (
                      <li key={r.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                        <span className="min-w-0 truncate font-semibold">
                          {r.method} •{" "}
                          <span className="text-muted-foreground">
                            {new Date(r.created_at).toLocaleDateString("bn-BD")}
                          </span>
                        </span>
                        <span className="shrink-0 text-end">
                          <span className="block font-extrabold">
                            +{money.amount(Number(r.amount))} {money.symbol}
                          </span>
                          <span
                            className={
                              badge.tone === "ok"
                                ? "text-[11px] font-semibold text-emerald-700"
                                : badge.tone === "bad"
                                  ? "text-[11px] font-semibold text-rose-600"
                                  : "text-[11px] font-semibold text-amber-700"
                            }
                          >
                            {badge.text}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* ============ STEP 2: gateway select ============ */}
        {step === 2 && (
          <div className="space-y-5 animate-in slide-in-from-right duration-300">
            <h2 className="text-center font-display text-2xl font-extrabold tracking-tight text-primary">
              Secure Payment
            </h2>
            <div className="rounded-xl bg-primary px-4 py-3 text-center text-sm font-extrabold text-primary-foreground">
              মোবাইল ব্যাংকিং
            </div>

            <div className="grid grid-cols-2 gap-3">
              {filteredGateways.map((m) => {
                const selected = method === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => setMethod(m.id)}
                    className={`group relative flex h-28 items-center justify-center rounded-2xl border bg-card p-4 transition-all active:scale-95 ${
                      selected
                        ? "border-primary ring-2 ring-primary"
                        : "hover:border-foreground/30"
                    }`}
                  >
                    <div className="flex h-14 w-full items-center justify-center overflow-hidden">
                      <GatewayLogo gateway={m} />
                    </div>
                    <div className="absolute bottom-1.5 left-0 right-0 truncate px-2 text-center text-[10px] font-extrabold text-muted-foreground">
                      {m.name}
                    </div>
                    {selected && (
                      <CheckCircle2 className="absolute right-1.5 top-1.5 h-4 w-4 text-primary" />
                    )}
                  </button>
                );
              })}
              {gatewaysLoading && (
                <div className="col-span-2 rounded-xl border bg-card p-4 text-center text-sm text-muted-foreground">
                  {t("common.loading")}
                </div>
              )}
              {!gatewaysLoading && gatewaysError && (
                <div className="col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-sm text-rose-700">
                  পেমেন্ট মেথড লোড করা যায়নি: {gatewaysError}{" "}
                  <button onClick={() => void refetchGateways()} className="font-bold underline">
                    আবার চেষ্টা করুন
                  </button>
                </div>
              )}
              {!gatewaysLoading && !gatewaysError && filteredGateways.length === 0 && (
                <div className="col-span-2 rounded-xl border bg-card p-4 text-center text-sm text-muted-foreground">
                  {t("payment.noMethods")}
                </div>
              )}
            </div>

            {highValueWarning && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="text-[11px] font-medium leading-snug">
                  ১০,০০০ টাকার বেশি — যাচাইয়ে ২-৩ ঘণ্টা লাগতে পারে।
                </p>
              </div>
            )}

            <Button
              onClick={() => method && setStep(3)}
              disabled={!method}
              className="h-14 w-full rounded-xl text-base font-extrabold"
            >
              পে করুন {money.amount(amt || 0)} {money.symbol}
            </Button>
          </div>
        )}

        {/* ============ STEP 3: send money + transaction ID ============ */}
        {step === 3 && activeMethod && (
          <div className="space-y-4 animate-in slide-in-from-right duration-300">
            {/* Header strip */}
            <div className="flex items-center justify-between rounded-2xl border bg-card px-4 py-3">
              <div className="flex items-center gap-3">
                <div
                  className={`flex h-12 w-16 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br p-1 ${gatewayGradient(
                    activeMethod.type,
                    activeMethod.name,
                  )}`}
                >
                  <GatewayLogo gateway={activeMethod} />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    প্রদেয়
                  </div>
                  <div className="text-xl font-extrabold">
                    {money.amount(amt)} {money.symbol}
                  </div>
                </div>
              </div>
              <div className="rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-extrabold text-primary">
                {detectGatewayKind(activeMethod).toUpperCase()}
              </div>
            </div>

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
                    {copyForGateway(activeMethod).hasUssd
                      ? `${copyForGateway(activeMethod).ussd} ডায়াল করুন অথবা ${activeMethod.name} অ্যাপ খুলুন`
                      : `${activeMethod.name} অ্যাপ খুলুন`}
                  </li>
                  <li className="flex gap-2">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/90 text-[11px] font-extrabold text-black">
                      ২
                    </span>
                    <span>
                      &quot;{copyForGateway(activeMethod).actionLabel}&quot; ক্লিক
                      করুন
                    </span>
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
                    <span>
                      কনফার্মেশন মেসেজ থেকে TrxID এনে নিচের ঘরে দিন
                    </span>
                  </li>
                </ol>
              }
            />

            {/* Inputs */}
            <div className="rounded-2xl border bg-card p-4 space-y-4">
              <div className="space-y-2">
                <Label className="ms-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {copyForGateway(activeMethod).expectsPhone
                    ? "আপনার মোবাইল নম্বর (যেটা থেকে পাঠিয়েছেন)"
                    : "আপনার অ্যাকাউন্ট / রেফারেন্স"}
                </Label>
                <Input
                  value={sender}
                  onChange={(e) => setSender(e.target.value)}
                  placeholder={
                    copyForGateway(activeMethod).expectsPhone
                      ? "01712345678"
                      : "Account / Reference"
                  }
                  className="h-12 rounded-xl border bg-background text-base font-semibold tracking-wider"
                  inputMode={
                    copyForGateway(activeMethod).expectsPhone ? "tel" : "text"
                  }
                />
              </div>

              <div className="space-y-2">
                <Label className="ms-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {t("wallet.transactionId")}
                </Label>
                <Input
                  value={trxId}
                  onChange={(e) => setTrxId(normalizeTrxId(e.target.value))}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData("text");
                    e.preventDefault();
                    setTrxId(normalizeTrxId(pasted));
                  }}
                  placeholder="TrxID দিন (e.g. 9A7B6C5D)"
                  className="h-12 rounded-xl border bg-background font-mono text-base font-semibold tracking-wider"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
                <p className="text-[10px] font-medium text-muted-foreground">
                  {copyForGateway(activeMethod).trxHint}
                </p>
              </div>
            </div>

            <Button
              onClick={submit}
              disabled={
                loading ||
                !isLikelyTrxId(trxId) ||
                (copyForGateway(activeMethod).expectsPhone && !isLikelyPhone(sender))
              }
              className={`h-14 w-full gap-2 rounded-xl text-base font-extrabold ${gatewayButtonTone(
                activeMethod.type,
                activeMethod.name,
              )}`}
            >
              <CheckCircle2 className="h-5 w-5" />
              {loading ? t("common.processing") : "ভেরিফাই"}
            </Button>

            <PaymentTrustBanner />

            <p className="text-center text-xs text-muted-foreground">
              {t("wallet.adminNote")}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
