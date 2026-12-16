import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMoney } from "@/lib/country";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { siteUrl } from "@/lib/site-url";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import {
  ArrowRight,
  BadgeCheck,
  Calendar,
  Check,
  Copy,
  Home,
  LogOut,
  Mail,
  Package,
  Pencil,
  Phone,
  RefreshCw,
  Ticket,
  Wallet,
  X,
} from "lucide-react";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "My Account — SMFTA SHOP" },
      {
        name: "description",
        content:
          "Manage your SMFTA SHOP account details, wallet balance, saved player IDs, and recent transactions.",
      },
      { property: "og:title", content: "My Account — SMFTA SHOP" },
      {
        property: "og:description",
        content: "Manage your SMFTA SHOP account details and wallet balance.",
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

type TopupRow = {
  id: string;
  amount: number;
  method: string;
  status: string;
  note: string | null;
  trx_id: string | null;
  created_at: string;
};

function statusMeta(status: string): { label: string; cls: string } {
  const s = status.toLowerCase();
  if (s === "approved" || s === "verified" || s === "complete" || s === "completed") {
    return { label: "যোগ হয়েছে", cls: "text-emerald-700" };
  }
  if (s === "manual_review") {
    return { label: "ম্যানুয়াল যাচাই", cls: "text-amber-700" };
  }
  if (s === "failed" || s === "rejected" || s === "cancelled") {
    return { label: "ব্যর্থ", cls: "text-rose-600" };
  }
  return { label: "যাচাই চলছে", cls: "text-amber-700" };
}

function ProfilePage() {
  const { user, loading: authLoading, refresh: refreshAuth, signOut } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const money = useMoney();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [stats, setStats] = useState<Stats>({ total: 0, processing: 0, completed: 0, spent: 0 });
  const [orders, setOrders] = useState<Order[]>([]);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [topups, setTopups] = useState<TopupRow[]>([]);
  const [txPage, setTxPage] = useState(0);
  const [refreshingBalance, setRefreshingBalance] = useState(false);

  // Inline edit state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate({ to: "/auth", search: { mode: "login" }, replace: true });
      return;
    }
    let cancelled = false;
    (async () => {
      const [{ data }, { data: os }, { data: tps }] = await Promise.all([
        supabase
          .from("profiles")
          .select("full_name, name, phone, balance, avatar_url")
          .eq("id", user.id)
          .maybeSingle(),
        supabase
          .from("orders")
          .select("id, product_name, package_label, price, status, created_at, account_link")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(50),
        (supabase as any)
          .from("wallet_topups")
          .select("id, amount, method, status, note, trx_id, created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(50),
      ]);

      if (cancelled) return;

      const raw = data as {
        full_name?: string | null;
        name?: string | null;
        phone?: string | null;
        balance?: unknown;
        avatar_url?: string | null;
      } | null;

      const resolvedName = (raw?.full_name || raw?.name || "").trim();
      const resolvedPhone = (raw?.phone || "").trim();

      const p: Profile = {
        full_name: resolvedName || null,
        phone: resolvedPhone || null,
        balance: Number(raw?.balance ?? 0),
        avatar_url: raw?.avatar_url ?? null,
      };
      setProfile(p);
      setEditName(resolvedName);
      setEditPhone(resolvedPhone);

      if (p.avatar_url) {
        if (/^https?:\/\//.test(p.avatar_url)) {
          setAvatarUrl(p.avatar_url);
        } else {
          const { data: signed } = await supabase.storage
            .from("avatars")
            .createSignedUrl(p.avatar_url, 3600);
          if (!cancelled) setAvatarUrl(signed?.signedUrl ?? null);
        }
      }

      if (tps) setTopups(tps as TopupRow[]);
      if (os) {
        const list = os as Order[];
        setOrders(list);
        const s = list.reduce<Stats>(
          (acc, o) => {
            acc.total += 1;
            acc.spent += Number(o.price) || 0;
            const st = o.status.toLowerCase();
            if (st === "complete" || st === "completed" || st === "delivered") acc.completed += 1;
            else if (st === "processing" || st === "pending") acc.processing += 1;
            return acc;
          },
          { total: 0, processing: 0, completed: 0, spent: 0 },
        );
        setStats(s);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, navigate]);

  const refreshBalance = async () => {
    if (!user) return;
    setRefreshingBalance(true);
    const { data, error } = await supabase
      .from("profiles")
      .select("balance")
      .eq("id", user.id)
      .maybeSingle();
    setRefreshingBalance(false);
    if (error) {
      toast.error("ব্যালেন্স আপডেট করা যায়নি।");
      return;
    }
    if (data) {
      setProfile((prev) =>
        prev ? { ...prev, balance: Number((data as { balance?: unknown }).balance ?? 0) } : prev,
      );
      toast.success("ব্যালেন্স আপডেট হয়েছে।");
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const trimmedName = editName.trim();
    const trimmedPhone = editPhone.trim();
    if (!trimmedName) {
      toast.error("অনুগ্রহ করে আপনার নাম লিখুন।");
      return;
    }
    setSavingProfile(true);
    const { error } = await (supabase as any)
      .from("profiles")
      .update({
        full_name: trimmedName,
        name: trimmedName,
        phone: trimmedPhone || null,
      })
      .eq("id", user.id);
    setSavingProfile(false);

    if (error) {
      toast.error(error.message || "প্রোফাইল সেভ করা যায়নি।");
      return;
    }

    setProfile((prev) =>
      prev ? { ...prev, full_name: trimmedName, phone: trimmedPhone || null } : prev,
    );
    setEditing(false);
    void refreshAuth();
    toast.success("প্রোফাইল আপডেট হয়েছে।");
  };

  const copyPlayerId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      toast.success("Player ID কপি হয়েছে।");
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      toast.error("কপি করা যায়নি।");
    }
  };

  const logout = async () => {
    await signOut();
    navigate({ to: "/", replace: true });
  };

  if (authLoading || !profile) {
    return (
      <div
        className="mx-auto max-w-[960px] px-4 py-6 pb-20 md:pb-12"
        aria-busy="true"
        aria-live="polite"
      >
        <Skeleton className="h-5 w-32" />
        <Skeleton className="mt-4 h-44 w-full rounded-2xl" />
        <Skeleton className="mt-4 h-20 w-full rounded-2xl" />
        <Skeleton className="mt-4 h-40 w-full rounded-2xl" />
      </div>
    );
  }

  const displayName =
    profile.full_name || user?.email?.split("@")[0] || t("profile.user") || "Account";
  const initials =
    (profile.full_name || user?.email || "U")
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "U";

  const createdAt = user?.created_at ? new Date(user.created_at) : null;
  const hasRealMemberDate =
    createdAt !== null && !Number.isNaN(createdAt.getTime()) && createdAt.getFullYear() > 1970;

  const savedIds = [
    ...new Set(
      orders
        .filter((o) => ["complete", "completed", "delivered"].includes(o.status.toLowerCase()))
        .map((o) => (o.account_link ?? "").trim())
        .filter(Boolean),
    ),
  ];

  const pageSize = 5;
  const totalPages = Math.max(1, Math.ceil(topups.length / pageSize));
  const pagedTopups = topups.slice(txPage * pageSize, txPage * pageSize + pageSize);

  return (
    <div className="mx-auto max-w-[960px] px-4 py-6 pb-20 md:pb-12">
      {/* Breadcrumb */}
      <nav
        className="mb-4 flex items-center gap-1.5 text-xs font-medium text-[#6B7280]"
        aria-label="Breadcrumb"
      >
        <Link to="/" className="inline-flex items-center gap-1 transition hover:text-[#1E1B4B]">
          <Home className="h-3.5 w-3.5" /> Home
        </Link>
        <span aria-hidden>/</span>
        <span className="font-semibold text-[#1E1B4B]">My Account</span>
      </nav>

      {/* Main Profile + Wallet Overview Card */}
      <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          {/* Identity */}
          <div className="flex min-w-0 items-start gap-4">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full border border-[#E5E7EB] bg-[#EEF2FF] sm:h-18 sm:w-18">
              {avatarUrl ? (
                <img src={avatarUrl} alt={displayName} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-xl font-black text-[#1E1B4B]">
                  {initials}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-black tracking-tight text-[#1E1B4B] sm:text-2xl">
                  {displayName}
                </h1>
                {user?.email_confirmed_at && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <BadgeCheck className="h-4 w-4" /> Verified
                  </span>
                )}
              </div>

              <div className="mt-1.5 space-y-1 text-xs text-[#4B5563] sm:text-sm">
                {user?.email && (
                  <div className="flex items-center gap-1.5 truncate">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                    <span className="truncate">{user.email}</span>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {profile.phone && (
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Phone className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                      {profile.phone}
                    </span>
                  )}
                  {hasRealMemberDate && createdAt && (
                    <span className="inline-flex items-center gap-1.5 text-[#6B7280]">
                      <Calendar className="h-3.5 w-3.5 shrink-0" />
                      সদস্য{" "}
                      {createdAt.toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  )}
                </div>
              </div>

              {!editing && (
                <button
                  type="button"
                  onClick={() => {
                    setEditName(profile.full_name || "");
                    setEditPhone(profile.phone || "");
                    setEditing(true);
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-bold text-[#1E1B4B] transition hover:border-[#1E1B4B]/40 hover:bg-[#F8F9FB]"
                >
                  <Pencil className="h-3.5 w-3.5" /> প্রোফাইল এডিট করুন
                </button>
              )}
            </div>
          </div>

          {/* Wallet Balance */}
          <div className="flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] p-4 sm:min-w-[260px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                ওয়ালেট ব্যালেন্স
              </span>
              <button
                type="button"
                onClick={() => void refreshBalance()}
                aria-label="ব্যালেন্স আপডেট করুন"
                className="grid h-7 w-7 place-items-center rounded-lg border border-[#E5E7EB] bg-white text-[#4B5563] transition hover:text-[#1E1B4B]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingBalance ? "animate-spin" : ""}`} />
              </button>
            </div>
            <div className="mt-1.5 text-2xl font-black tabular-nums text-[#1E1B4B] sm:text-3xl">
              {money.amount(Number(profile.balance))}{" "}
              <span className="text-base font-bold text-[#4B5563]">{money.symbol}</span>
            </div>
            <Link to="/wallet" className="mt-3 block">
              <Button className="h-10 w-full gap-1.5 rounded-lg bg-[#1E1B4B] text-xs font-bold text-white hover:bg-[#312E81] sm:text-sm">
                <Wallet className="h-4 w-4" /> টাকা যোগ করুন (Add Money)
              </Button>
            </Link>
          </div>
        </div>

        {/* Inline Edit Form */}
        {editing && (
          <form
            onSubmit={saveProfile}
            className="mt-5 border-t border-[#E5E7EB] pt-5"
            aria-label="Edit profile information"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-black text-[#1E1B4B]">ব্যক্তিগত তথ্য আপডেট করুন</h2>
              <button
                type="button"
                onClick={() => setEditing(false)}
                aria-label="বন্ধ করুন"
                className="rounded-lg p-1 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="profile-name" className="text-xs font-bold text-[#374151]">
                  আপনার নাম
                </Label>
                <Input
                  id="profile-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="আপনার পুরো নাম লিখুন"
                  className="h-10 rounded-lg bg-white text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profile-phone" className="text-xs font-bold text-[#374151]">
                  মোবাইল নম্বর
                </Label>
                <Input
                  id="profile-phone"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  inputMode="tel"
                  className="h-10 rounded-lg bg-white text-sm"
                />
              </div>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditing(false)}
                className="h-9 rounded-lg px-4 text-xs font-bold"
              >
                বাতিল
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={savingProfile}
                className="h-9 rounded-lg bg-[#1E1B4B] px-5 text-xs font-bold text-white hover:bg-[#312E81]"
              >
                {savingProfile ? "সেভ হচ্ছে…" : "সেভ করুন"}
              </Button>
            </div>
          </form>
        )}

        {/* Account Summary Metrics Bar */}
        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#E5E7EB] pt-5 sm:grid-cols-4">
          <div>
            <div className="text-[11px] font-semibold text-[#6B7280]">মোট অর্ডার</div>
            <div className="mt-0.5 text-lg font-black tabular-nums text-[#1E1B4B]">
              {stats.total}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-[#6B7280]">সম্পন্ন অর্ডার</div>
            <div className="mt-0.5 text-lg font-black tabular-nums text-emerald-700">
              {stats.completed}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-[#6B7280]">চলমান অর্ডার</div>
            <div className="mt-0.5 text-lg font-black tabular-nums text-amber-700">
              {stats.processing}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-[#6B7280]">মোট খরচ</div>
            <div className="mt-0.5 text-lg font-black tabular-nums text-[#1E1B4B]">
              {money.amount(Number(stats.spent))} {money.symbol}
            </div>
          </div>
        </div>
      </section>

      {/* Quick Navigation: Orders & Codes */}
      <section className="mt-4 grid gap-3 sm:grid-cols-2">
        <Link
          to="/orders"
          className="flex items-center gap-3.5 rounded-2xl border border-[#E5E7EB] bg-white p-4 transition hover:border-[#1E1B4B]/40"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#EEF2FF] text-[#1E1B4B]">
            <Package className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-[#1E1B4B]">আমার অর্ডার (My Orders)</span>
            <span className="block text-xs text-[#6B7280]">
              {stats.total > 0
                ? `${stats.total}টি অর্ডারের স্ট্যাটাস ও ইনভয়েস দেখুন`
                : "আপনার সব অর্ডার এখান থেকে ট্র্যাক করুন"}
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-[#6B7280]" />
        </Link>

        <Link
          to="/codes"
          className="flex items-center gap-3.5 rounded-2xl border border-[#E5E7EB] bg-white p-4 transition hover:border-[#1E1B4B]/40"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#EEF2FF] text-[#1E1B4B]">
            <Ticket className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-[#1E1B4B]">
              ভাউচার ও কোড (My Codes)
            </span>
            <span className="block text-xs text-[#6B7280]">
              কেনা রিডিম কোড ও গিফট কার্ড দেখুন
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-[#6B7280]" />
        </Link>
      </section>

      {/* Saved Player IDs (shown cleanly only when relevant or concise single-row empty state) */}
      {savedIds.length > 0 && (
        <section className="mt-4 rounded-2xl border border-[#E5E7EB] bg-white p-5">
          <h2 className="text-sm font-black text-[#1E1B4B]">সেভ করা Player ID</h2>
          <ul className="mt-3 divide-y divide-[#F3F4F6]">
            {savedIds.slice(0, 6).map((id) => (
              <li key={id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="truncate font-mono text-sm font-semibold text-[#111827]">{id}</span>
                <button
                  type="button"
                  onClick={() => void copyPlayerId(id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1 text-xs font-bold text-[#374151] transition hover:bg-[#F8F9FB] hover:text-[#1E1B4B]"
                >
                  {copiedId === id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" /> কপি হয়েছে
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> কপি
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Recent Wallet Transactions */}
      <section className="mt-4 rounded-2xl border border-[#E5E7EB] bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-black text-[#1E1B4B] sm:text-base">
            সাম্প্রতিক লেনদেন (Transactions)
          </h2>
          {topups.length > 0 && (
            <span className="text-xs font-medium text-[#6B7280] tabular-nums">
              মোট {topups.length}টি
            </span>
          )}
        </div>

        {topups.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm text-[#6B7280]">এখনো কোনো ওয়ালেট লেনদেন হয়নি।</p>
            <Link to="/wallet" className="mt-3 inline-block">
              <Button
                variant="outline"
                size="sm"
                className="h-9 rounded-lg border-[#E5E7EB] px-4 text-xs font-bold text-[#1E1B4B]"
              >
                প্রথমবার টাকা যোগ করুন
              </Button>
            </Link>
          </div>
        ) : (
          <>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-xs font-semibold text-[#6B7280]">
                    <th className="py-2.5 pe-3">তারিখ</th>
                    <th className="py-2.5 pe-3">TrxID</th>
                    <th className="py-2.5 pe-3">মাধ্যম</th>
                    <th className="py-2.5 pe-3">পরিমাণ</th>
                    <th className="py-2.5 text-right">স্ট্যাটাস</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F4F6]">
                  {pagedTopups.map((tp) => {
                    const st = statusMeta(tp.status);
                    return (
                      <tr key={tp.id}>
                        <td className="py-3 pe-3 text-xs text-[#4B5563] tabular-nums">
                          {new Date(tp.created_at).toLocaleDateString("en-GB")}
                        </td>
                        <td className="py-3 pe-3 font-mono text-xs font-semibold text-[#111827]">
                          {tp.trx_id || tp.id.slice(0, 8)}
                        </td>
                        <td className="py-3 pe-3 text-xs font-semibold text-[#374151]">
                          {tp.method}
                        </td>
                        <td className="py-3 pe-3 text-xs font-bold tabular-nums text-[#1E1B4B]">
                          +{money.amount(Number(tp.amount))} {money.symbol}
                        </td>
                        <td className={`py-3 text-right text-xs font-bold ${st.cls}`}>
                          {st.label}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {topups.length > pageSize && (
              <div className="mt-4 flex items-center justify-between border-t border-[#F3F4F6] pt-3 text-xs">
                <span className="text-[#6B7280] tabular-nums">
                  পৃষ্ঠা {txPage + 1} / {totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={txPage === 0}
                    onClick={() => setTxPage((p) => Math.max(0, p - 1))}
                    className="rounded-lg border border-[#E5E7EB] px-3 py-1.5 font-bold text-[#374151] transition hover:bg-[#F8F9FB] disabled:opacity-40"
                  >
                    আগের
                  </button>
                  <button
                    type="button"
                    disabled={(txPage + 1) * pageSize >= topups.length}
                    onClick={() => setTxPage((p) => p + 1)}
                    className="rounded-lg border border-[#E5E7EB] px-3 py-1.5 font-bold text-[#374151] transition hover:bg-[#F8F9FB] disabled:opacity-40"
                  >
                    পরের
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Sign Out */}
      <div className="mt-6 flex justify-center">
        <button
          type="button"
          onClick={() => void logout()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-bold text-[#4B5563] transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#ED1C24]"
        >
          <LogOut className="h-3.5 w-3.5" /> {t("common.logout") || "লগআউট"}
        </button>
      </div>
    </div>
  );
}
