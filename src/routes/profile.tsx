import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMoney } from "@/lib/country";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { siteUrl } from "@/lib/site-url";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import {
  ArrowRight,
  BadgeCheck,
  Home,
  LogOut,
  Mail,
  Package,
  RefreshCw,
  Ticket,
  Wallet,
} from "lucide-react";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Profile — SMFTA SHOP" },
      {
        name: "description",
        content:
          "Manage your SMFTA SHOP account profile, contact details, referral code and view your personal order and spending statistics.",
      },
      { property: "og:title", content: "Profile — SMFTA SHOP" },
      {
        property: "og:description",
        content: "Manage your SMFTA SHOP account details and view your order statistics.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/profile") },
      { name: "robots", content: "noindex" },
    ],
    links: [{ rel: "canonical", href: siteUrl("/profile") }],
  }),
  component: ProfilePage,
});

type Profile = {
  full_name: string | null;
  phone: string | null;
  balance: number;
  avatar_url: string | null;
};

type Stats = { total: number; processing: number; completed: number; spent: number };
type Order = {
  id: string;
  product_name: string;
  package_label: string;
  price: number;
  status: string;
  created_at: string;
  account_link?: string | null;
};

/**
 * v7 — reference account structure only: breadcrumb, purple banner with
 * concentric circles, centred ~80px avatar overlapping the banner, name +
 * gold Verified badge, email, …@user line, pale-grey Current Balance box,
 * Orders/Codes rows, Your numbers + Saved player IDs, Recent Transactions.
 * No stat boxes, no tabs, no Personal Information form, no Refer & Earn.
 * "Member since" shows only for a real date — the 1970 seed quirk is hidden.
 */
function ProfilePage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const money = useMoney();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [stats, setStats] = useState<Stats>({ total: 0, processing: 0, completed: 0, spent: 0 });
  const [orders, setOrders] = useState<Order[]>([]);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [topups, setTopups] = useState<
    {
      id: string;
      amount: number;
      method: string;
      status: string;
      note: string | null;
      trx_id: string | null;
      created_at: string;
    }[]
  >([]);
  // L-3 — Recent Transactions পেজিনেশন (প্রতি পেজে ৫টি)।
  const [txPage, setTxPage] = useState(0);
  const [refreshingBalance, setRefreshingBalance] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
      return;
    }
    (async () => {
      const { data } = await supabase
        .from("profiles")
        .select("full_name, phone, balance, avatar_url")
        .eq("id", user.id)
        .maybeSingle();
      const p = (data as Profile) ?? {
        full_name: "",
        phone: "",
        balance: 0,
        avatar_url: null,
      };
      setProfile(p);
      if (p.avatar_url) {
        if (/^https?:\/\//.test(p.avatar_url)) {
          setAvatarUrl(p.avatar_url);
        } else {
          const { data: signed } = await supabase.storage
            .from("avatars")
            .createSignedUrl(p.avatar_url, 3600);
          setAvatarUrl(signed?.signedUrl ?? null);
        }
      }

      const { data: os } = await supabase
        .from("orders")
        .select("id, product_name, package_label, price, status, created_at, account_link")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);
      const { data: tps } = await (supabase as any)
        .from("wallet_topups")
        .select("id, amount, method, status, note, trx_id, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (tps) setTopups(tps as typeof topups);
      if (os) {
        setOrders(os as Order[]);
        const s = (os as { status: string; price: number }[]).reduce<Stats>(
          (acc: Stats, o: { status: string; price: number }) => {
            acc.total += 1;
            acc.spent += Number(o.price) || 0;
            if (o.status === "complete") acc.completed += 1;
            else if (o.status === "processing" || o.status === "pending") acc.processing += 1;
            return acc;
          },
          { total: 0, processing: 0, completed: 0, spent: 0 },
        );
        setStats(s);
      }
    })();
  }, [user, authLoading, navigate]);

  const refreshBalance = async () => {
    if (!user) return;
    setRefreshingBalance(true);
    const { data } = await supabase
      .from("profiles")
      .select("balance")
      .eq("id", user.id)
      .maybeSingle();
    setRefreshingBalance(false);
    if (data) {
      setProfile((prev) =>
        prev ? { ...prev, balance: Number((data as { balance?: unknown }).balance ?? 0) } : prev,
      );
      toast.success("ব্যালেন্স আপডেট হয়েছে।");
    }
  };

  const logout = async () => {
    await supabase.auth.signOut();
    navigate({ to: "/", replace: true });
  };

  if (authLoading || !profile) {
    return (
      <div className="container mx-auto max-w-[1020px] px-4 py-6 pb-28" aria-busy="true" aria-live="polite">
        <h1 className="sr-only">Your SMFTA SHOP account profile</h1>
        <Skeleton className="h-[240px] w-full rounded-3xl" />
        <Skeleton className="mt-4 h-24 w-full rounded-2xl" />
        <Skeleton className="mt-4 h-40 w-full rounded-2xl" />
      </div>
    );
  }

  const displayName = profile.full_name || t("profile.user");
  const initials = ((profile.full_name || user?.email || "U")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "U");
  // The local seed account carries a 1970 created_at — never a real member
  // date, so the "Member since" row is hidden for it.
  const createdAt = user?.created_at ? new Date(user.created_at) : null;
  const hasRealMemberDate = createdAt !== null && createdAt.getFullYear() > 1970;
  // L-4 — শুধু সম্পন্ন (complete/completed/delivered) অর্ডারের ID — লেখায়
  // যেমন বলা আছে। বাতিল/চলমান অর্ডারের ID এখানে আসে না।
  const savedIds = [
    ...new Set(
      orders
        .filter((o) => ["complete", "completed", "delivered"].includes(o.status.toLowerCase()))
        .map((o) => (o.account_link ?? "").trim())
        .filter(Boolean),
    ),
  ];

  return (
    <div className="container mx-auto max-w-[1020px] px-4 py-6 pb-28 animate-in fade-in duration-500">
      <h1 className="sr-only">Your SMFTA SHOP account profile</h1>

      {/* Breadcrumb: Home / Account */}
      <nav className="mb-4 flex items-center gap-1.5 text-sm text-[#6B7280]" aria-label="Breadcrumb">
        <Link to="/" className="inline-flex items-center gap-1 font-semibold hover:text-[#111827]">
          <Home className="h-4 w-4" /> Home
        </Link>
        <span aria-hidden>/</span>
        <span className="font-bold text-[#111827]">Account</span>
      </nav>

      {/* Purple banner with concentric circles + centred overlapping avatar */}
      <section className="overflow-hidden rounded-3xl border border-border bg-card shadow-[0_1px_2px_rgb(15_23_42/0.05)]">
        <div className="relative h-[240px] overflow-hidden bg-gradient-to-br from-[#7C3AED] via-[#9333EA] to-[#C026D3]">
          <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full border-[12px] border-white/15" />
          <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-48 w-48 -translate-x-1/2 -translate-y-1/2 rounded-full border-[12px] border-white/10" />
          <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/10" />
        </div>
        <div className="px-5 pb-6 text-center">
          <div className="-mt-10 flex justify-center">
            <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full bg-[#DBEAFE] ring-4 ring-white">
              {avatarUrl ? (
                <img src={avatarUrl} alt="avatar" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-2xl font-black text-[#1E40AF]">
                  {initials}
                </div>
              )}
            </div>
          </div>
          <div className="mt-3 flex items-center justify-center gap-2">
            <span className="truncate text-lg font-black uppercase tracking-tight">
              {displayName}
            </span>
            {/* L-1 — "Verified" শুধু ইমেইল নিশ্চিত (email_confirmed_at) থাকলে;
                নইলে কোনো ব্যাজ নয় — সবাইকে Verified দেখানো বিভ্রান্তিকর। */}
            {user?.email_confirmed_at ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-black text-[#92400E] ring-1 ring-inset ring-[#FDE68A]">
                <BadgeCheck className="h-3.5 w-3.5" /> Verified
              </span>
            ) : null}
          </div>
          <div className="mt-1 flex items-center justify-center gap-1.5 truncate text-sm text-muted-foreground">
            <Mail className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{user?.email}</span>
          </div>
          <div className="mt-0.5 text-sm text-muted-foreground">
            {user?.id ? `${user.id.slice(0, 6)}@user` : ""}
          </div>

          {/* Current Balance — pale-grey box */}
          <div className="mx-auto mt-5 max-w-md rounded-2xl bg-[#F3F4F6] px-4 py-4 text-center">
            <div className="text-xs font-semibold text-[#6B7280]">Current Balance</div>
            <div className="mt-1 flex items-center justify-center gap-2">
              <span className="text-3xl font-black text-[#111827]">
                {money.amount(Number(profile.balance))} {money.symbol}
              </span>
              <button
                type="button"
                onClick={() => void refreshBalance()}
                aria-label="ব্যালেন্স আপডেট করুন"
                className="grid h-8 w-8 place-items-center rounded-full bg-white text-[#6B7280] shadow-sm transition hover:text-[#111827] active:scale-95"
              >
                <RefreshCw className={`h-4 w-4 ${refreshingBalance ? "animate-spin" : ""}`} />
              </button>
            </div>
            <div className="mt-3 flex items-center justify-center gap-2">
              <Link to="/wallet">
                <Button size="sm" className="h-10 gap-1.5 rounded-lg bg-[#111827] px-5 font-bold text-white hover:bg-black">
                  <Wallet className="h-4 w-4" /> Add Money
                </Button>
              </Link>

            </div>
          </div>
        </div>
      </section>

      {/* Orders / Codes — side by side */}
      <section className="mt-4 grid gap-3 sm:grid-cols-2">
        <Link
          to="/orders"
          className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 transition hover:border-[#ED1C24]/40"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FEF2F2] text-[#ED1C24]">
            <Package className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold">Orders</span>
            <span className="block text-xs text-muted-foreground">
              Track and review your Orders
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Link>
        <Link
          to="/codes"
          className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 transition hover:border-[#ED1C24]/40"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FEF2F2] text-[#ED1C24]">
            <Ticket className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold">Codes</span>
            <span className="block text-xs text-muted-foreground">
              Voucher &amp; redeem codes
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Link>
      </section>

      {/* Your numbers + Saved player IDs — side by side */}
      <section className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-5">
          <h2 className="text-base font-black">Your numbers</h2>
          <div className="mt-3 rounded-xl border border-dashed border-border p-4 text-sm leading-relaxed text-muted-foreground">
            {stats.total === 0 ? (
              <>
                No Orders yet. Your Orders, savings and most-bought product show here after your
                first top-up.
                <Link to="/" className="mt-3 flex w-fit">
                  <Button size="sm" className="h-9 bg-[#111827] font-bold text-white hover:bg-black">
                    Browse products
                  </Button>
                </Link>
              </>
            ) : (
              <span className="text-foreground">
                {stats.total}টি অর্ডার • সম্পন্ন {stats.completed}টি • মোট খরচ{" "}
                {money.amount(Number(stats.spent))} {money.symbol}
              </span>
            )}
          </div>
          {hasRealMemberDate && createdAt && (
            <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-sm">
              <span className="text-muted-foreground">Member since</span>
              <span className="font-bold">
                {createdAt.toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </span>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-card p-5">
          <h2 className="text-base font-black">Saved player IDs</h2>
          <div className="mt-3 rounded-xl border border-dashed border-border p-4 text-sm leading-relaxed text-muted-foreground">
            {savedIds.length > 0 ? (
              <ul className="space-y-1.5">
                {savedIds.slice(0, 5).map((id) => (
                  <li key={id} className="truncate font-mono text-[13px] font-bold text-foreground">
                    {id}
                  </li>
                ))}
              </ul>
            ) : (
              "Player IDs from your completed Orders are kept here, ready to top up again."
            )}
          </div>
        </div>
      </section>

      {/* Recent Transactions */}
      <section className="mt-4 rounded-2xl border border-border bg-card p-5">
        <h2 className="text-base font-black">Recent Transactions</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="py-2 pe-2 font-bold">Created At ↕</th>
                <th className="py-2 pe-2 font-bold">TrxId</th>
                <th className="py-2 pe-2 font-bold">Amount</th>
                <th className="py-2 pe-2 font-bold">Note</th>
                <th className="py-2 font-bold">Type</th>
              </tr>
            </thead>
            <tbody>
              {topups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted-foreground">
                    No transactions yet.
                  </td>
                </tr>
              ) : (
                topups.slice(txPage * 5, txPage * 5 + 5).map((tp) => (
                  <tr key={tp.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 pe-2 text-xs">
                      {new Date(tp.created_at).toLocaleDateString("en-GB")}
                    </td>
                    {/* L-3 — আসল TrxID; না থাকলে রেকর্ড ID-র প্রথম ৮ অক্ষর। */}
                    <td className="py-2.5 pe-2 font-mono text-xs">{tp.trx_id || tp.id.slice(0, 8)}</td>
                    <td className="py-2.5 pe-2 font-bold">
                      {money.amount(Number(tp.amount))} {money.symbol}
                    </td>
                    <td className="max-w-[140px] truncate py-2.5 pe-2 text-xs text-muted-foreground">
                      {tp.note ?? tp.status}
                    </td>
                    <td className="py-2.5 text-xs font-bold">{tp.method}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          <span className="text-muted-foreground">
            Page {txPage + 1} of {Math.max(1, Math.ceil(topups.length / 5))}
          </span>
          <button
            type="button"
            disabled={txPage === 0}
            onClick={() => setTxPage((p) => Math.max(0, p - 1))}
            className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-muted-foreground disabled:opacity-50"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={(txPage + 1) * 5 >= topups.length}
            onClick={() => setTxPage((p) => p + 1)}
            className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-muted-foreground disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </section>

      {/* Small plain Log Out link at the very bottom */}
      <div className="mt-8 text-center">
        <button
          type="button"
          onClick={() => void logout()}
          className="inline-flex items-center gap-1.5 text-sm font-bold text-[#6B7280] underline underline-offset-2 transition hover:text-[#ED1C24]"
        >
          <LogOut className="h-4 w-4" /> {t("common.logout")}
        </button>
      </div>
    </div>
  );
}
