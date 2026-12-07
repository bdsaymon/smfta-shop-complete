import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Gift, Ticket, Wallet } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { siteUrl } from "@/lib/site-url";
import { redeemCode } from "@/lib/redeem.functions";

export const Route = createFileRoute("/codes")({
  head: () => ({
    meta: [
      { title: "My Codes — MSFTA SHOP" },
      {
        name: "description",
        content: "Redeem voucher codes for wallet credit or checkout discount.",
      },
      { property: "og:title", content: "My Codes — MSFTA SHOP" },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/codes") },
      { name: "robots", content: "noindex" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/codes") }],
  }),
  component: CodesPage,
});

type MyRedemption = {
  id: string;
  code_id: string;
  kind: string;
  amount: number | null;
  percent: number | null;
  order_id: string | null;
  created_at: string;
  code: string;
};

/**
 * v9.3 — My Codes: রিডিম ফর্ম + নিজের রিডিম করা কোডের তালিকা।
 * আগে পেজটি চিরতরে খালি ছিল — এখনো কোনো ভুয়া কোড দেখানো হয় না;
 * তালিকায় শুধু এই ইউজারের আসল রিডেমশন (`redeem_code_redemptions`,
 * RLS-এ নিজেরটাই পড়া যায়)।
 *
 *   - টাকার অঙ্কের কোড → সার্ভার ফাংশন `redeemCode` এক অ্যাটমিক
 *     ধাপে ওয়ালেটে ক্রেডিট দেয় (apply_redeem_credit RPC)।
 *   - শতাংশের কোড → এখানে খরচ হয় না; যাচাই করে জানানো হয় কত %
 *     ছাড়, আর চেকআউটের কুপন বক্সে কোডটি লিখতে বলা হয় — ছাড়
 *     অর্ডার তৈরির সময় সার্ভার প্রয়োগ করে।
 * একই কোড একই ইউজার দুইবার ব্যবহার করতে পারে না।
 */
function CodesPage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [code, setCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [creditResult, setCreditResult] = useState<{
    code: string;
    amount: number;
    newBalance: number;
  } | null>(null);
  const [discountInfo, setDiscountInfo] = useState<{
    code: string;
    percent: number;
  } | null>(null);

  const [redemptions, setRedemptions] = useState<MyRedemption[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const loadRedemptions = useCallback(async () => {
    if (!user) return;
    setListLoading(true);
    setListError(null);
    const { data, error } = await supabase
      .from("redeem_code_redemptions")
      .select("id,code_id,kind,amount,percent,order_id,created_at,redeem_codes(code)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (error) {
      setListError(error.message);
      setRedemptions([]);
    } else {
      setRedemptions(
        ((data ?? []) as any[]).map((r) => ({
          id: r.id,
          code_id: r.code_id,
          kind: r.kind,
          amount: r.amount,
          percent: r.percent,
          order_id: r.order_id,
          created_at: r.created_at,
          code: r.redeem_codes?.code ?? "—",
        })),
      );
    }
    setListLoading(false);
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
      return;
    }
    void loadRedemptions();
  }, [user, authLoading, navigate, loadRedemptions]);

  const handleRedeem = async () => {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) {
      setRedeemError("কোডটি লিখুন।");
      return;
    }
    setRedeeming(true);
    setRedeemError(null);
    setCreditResult(null);
    setDiscountInfo(null);
    try {
      const result = await redeemCode({ data: { code: trimmed } });
      if (result.kind === "credit") {
        setCreditResult({
          code: result.code,
          amount: result.amount,
          newBalance: result.newBalance,
        });
        toast.success(`৳ ${result.amount.toLocaleString("en-IN")} ওয়ালেটে যোগ হয়েছে ✅`);
        setCode("");
        void loadRedemptions();
      } else {
        // ছাড়ের কোড: এখানে খরচ হয়নি — চেকআউটে প্রয়োগ হবে।
        setDiscountInfo({ code: result.code, percent: result.percent });
        toast.success(`${result.percent}% ছাড়ের কোড — চেকআউটে প্রয়োগ করুন ✅`);
      }
    } catch (e) {
      setRedeemError(e instanceof Error ? e.message : "রিডিম করা যায়নি।");
    } finally {
      setRedeeming(false);
    }
  };

  if (authLoading || !user) {
    return (
      <div className="container mx-auto max-w-3xl px-4 py-8 pb-28" aria-busy="true" aria-live="polite">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="mt-6 h-24 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-3xl px-4 py-8 pb-28 animate-in fade-in duration-500">
      <h1 className="text-3xl font-black tracking-tight text-[#111827]">My Codes</h1>
      <p className="mt-1 text-sm text-[#6B7280]">
        রিডিম কোড লিখুন — টাকার অঙ্ক হলে ওয়ালেটে ক্রেডিট পাবেন, শতাংশ হলে
        চেকআউটে ছাড় পাবেন।
      </p>

      {/* রিডিম ফর্ম */}
      <div className="mt-6 rounded-3xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#ED1C24]/10 text-[#ED1C24]">
            <Gift className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-black tracking-tight">কোড রিডিম করুন</h2>
            <p className="text-xs text-muted-foreground">
              একই কোড একবারই ব্যবহার করা যায়।
            </p>
          </div>
        </div>
        <div className="mt-4 space-y-2">
          <Label className="ms-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            রিডিম কোড
          </Label>
          <div className="flex gap-2">
            <Input
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase());
                setRedeemError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleRedeem();
              }}
              placeholder="যেমন PROMO-2026"
              className="h-12 rounded-xl border bg-background font-mono text-sm font-semibold tracking-wider"
              autoCapitalize="characters"
              spellCheck={false}
            />
            <Button
              onClick={() => void handleRedeem()}
              disabled={redeeming || !code.trim()}
              className="h-12 shrink-0 rounded-xl bg-[#ED1C24] px-5 font-extrabold text-white hover:bg-red-700"
            >
              {redeeming ? "যাচাই…" : "রিডিম"}
            </Button>
          </div>
          {redeemError && (
            <p className="text-xs font-medium text-rose-600">{redeemError}</p>
          )}
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            টাকার অঙ্কের কোড (যেমন ৳ ৫০০) ওয়ালেটে ক্রেডিট দেবে। শতাংশের
            কোড (যেমন ২৫%) চেকআউটের কুপন বক্সে লিখলে অর্ডারের মোট থেকে
            ছাড় যাবে।
          </p>
        </div>

        {creditResult && (
          <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/30">
            <p className="flex items-center gap-2 text-sm font-extrabold text-emerald-800 dark:text-emerald-200">
              <Wallet className="h-4 w-4" /> ৳ {creditResult.amount.toLocaleString("en-IN")} ওয়ালেটে যোগ হয়েছে ✅
            </p>
            <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
              কোড {creditResult.code} · নতুন ব্যালান্স ৳ {creditResult.newBalance.toLocaleString("en-IN")}
            </p>
            <Link
              to="/wallet"
              className="mt-2 inline-block text-xs font-bold text-emerald-700 underline dark:text-emerald-300"
            >
              ওয়ালেট দেখুন →
            </Link>
          </div>
        )}

        {discountInfo && (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
            <p className="text-sm font-extrabold text-amber-800 dark:text-amber-200">
              {discountInfo.percent}% ছাড়ের কোড ✅
            </p>
            <p className="mt-1 text-xs leading-relaxed text-amber-700 dark:text-amber-300">
              কোড {discountInfo.code} — এই কোডটি এখনো খরচ হয়নি। চেকআউটের
              সময় কুপন বক্সে কোডটি লিখুন, অর্ডারের মোট থেকে{" "}
              {discountInfo.percent}% ছাড় যাবে। একবার অর্ডারে প্রয়োগ
              হলেই কোডটি ব্যবহৃত হিসেবে চিহ্নিত হবে।
            </p>
            <Link
              to="/shop"
              className="mt-2 inline-block text-xs font-bold text-amber-700 underline dark:text-amber-300"
            >
              দোকান দেখুন →
            </Link>
          </div>
        )}
      </div>

      {/* আমার রিডিম করা কোড */}
      <h2 className="mt-8 text-lg font-black tracking-tight">আমার রিডিম করা কোড</h2>
      {listLoading ? (
        <Skeleton className="mt-3 h-20 w-full rounded-2xl" />
      ) : listError ? (
        <p className="mt-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          তালিকা লোড করা যায়নি: {listError}
        </p>
      ) : redemptions.length === 0 ? (
        <p className="mt-3 flex items-center justify-center gap-2 rounded-2xl border bg-card p-6 text-center text-sm text-[#6B7280]">
          <Ticket className="h-4 w-4 shrink-0" />
          You do not have any codes yet.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {redemptions.map((r) => (
            <li
              key={r.id}
              className="flex items-center gap-3 rounded-2xl border bg-card p-4"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ED1C24]/10 text-[#ED1C24]">
                <Ticket className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-mono text-sm font-bold tracking-wider">{r.code}</p>
                <p className="text-xs text-muted-foreground">
                  {r.kind === "credit"
                    ? `৳ ${Number(r.amount ?? 0).toLocaleString("en-IN")} ওয়ালেট ক্রেডিট`
                    : `${Number(r.percent ?? 0)}% ছাড়${r.order_id ? ` · অর্ডারে প্রয়োগ হয়েছে` : " · চেকআউটে প্রয়োগের অপেক্ষায়"}`}
                  {" · "}
                  {new Date(r.created_at).toLocaleDateString("bn-BD", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                ব্যবহৃত
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
