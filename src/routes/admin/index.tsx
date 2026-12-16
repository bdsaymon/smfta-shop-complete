import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Package,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  TriangleAlert,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import { GlassCard, PageHeader, SectionHeader, StatusPill, DataTable } from "@/components/dashboard/ui";
import { AStat, APanel, ABadge, AButton } from "@/components/admin/controls";
import { listPaymentVerificationLogs } from "@/lib/payment-verify.functions";
import { getAdminDashboardData } from "@/lib/admin-session.functions";
import { useAuth } from "@/lib/auth";
import { useLang } from "@/lib/lang";
import { supabase } from "@/lib/db";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";

export const Route = createFileRoute("/admin/")({
  head: () => ({
    meta: [
      { title: "Dashboard — SMFTA SHOP Admin" },
      { name: "description", content: "Admin dashboard overview — revenue, orders, users, and recent activity for SMFTA SHOP." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Dashboard,
});

type RecentOrder = {
  id: string;
  displayId: string;
  name: string;
  item: string;
  amount: string;
  status: string;
  created_at: string;
};

type TopProduct = { name: string; revenue: number; count: number };
type LowStockRow = { id: string; name: string; stock: number; threshold: number };
type ActivityItem = {
  id: string;
  kind: "order" | "signup";
  title: string;
  detail: string;
  created_at: string;
};

function Dashboard() {
  const { session } = useAuth();
  const { lang, t } = useLang();
  const [loading, setLoading] = useState(true);
  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);
  const [lowStock, setLowStock] = useState<LowStockRow[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [stats, setStats] = useState({
    totalRevenue: 0,
    orderCount: 0,
    userCount: 0,
    cancelRate: 0,
    productCount: 0,
    activeOffers: 0,
    pendingOrders: 0,
    completeOrders: 0,
    cancelledOrders: 0,
    processingOrders: 0,
    avgOrder: 0,
    todaySignups: 0,
  });
  const [monthly, setMonthly] = useState<{ m: string; v: number }[]>([]);
  const [weekly, setWeekly] = useState<{ d: string; a: number; b: number }[]>([]);
  const [recent, setRecent] = useState<RecentOrder[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<
    { id: string; amount: number | null; method: string | null; trx: string | null; created_at: string }[]
  >([]);
  const [pendingFailed, setPendingFailed] = useState(false);

  const isBearerAdmin = Boolean(session?.access_token?.startsWith("jineshop_adm."));

  const load = async () => {
    setLoading(true);
    let orders: any[] = [];
    let profiles: any[] = [];
    let productCount = 0;
    let activeOffers = 0;
    let stockRows: any[] = [];
    let serverPendingLogs: any[] | null = null;

    if (isBearerAdmin && session?.access_token) {
      try {
        const dash = await getAdminDashboardData({ data: { token: session.access_token } });
        orders = dash.orders ?? [];
        profiles = dash.profiles ?? [];
        productCount = dash.productCount ?? 0;
        activeOffers = dash.activeOffers ?? 0;
        stockRows = dash.stockRows ?? [];
        serverPendingLogs = dash.pendingLogs ?? [];
      } catch {
        serverPendingLogs = [];
      }
    } else {
      const [ordersRes, profilesRes, productsRes, offersRes, stockRes] = await Promise.all([
        supabase
          .from("orders")
          .select("id,user_id,product_name,package_label,price,status,created_at")
          .order("created_at", { ascending: false })
          .limit(500),
        supabase.from("profiles").select("id,name,email,created_at"),
        supabase.from("products").select("id", { count: "exact", head: true }),
        supabase.from("offers").select("id", { count: "exact", head: true }).eq("status", "active"),
        supabase.from("products").select("id,name,stock,low_stock_threshold").limit(1000),
      ]);
      orders = ordersRes.data ?? [];
      profiles = profilesRes.data ?? [];
      productCount = productsRes.count ?? 0;
      activeOffers = offersRes.count ?? 0;
      stockRows = ((stockRes as any).data ?? []) as any[];
    }

    const complete = orders.filter((o: any) => o.status === "complete");
    const cancelled = orders.filter((o: any) => o.status === "cancelled");
    const processing = orders.filter((o: any) => o.status === "processing");
    const pending = orders.filter((o: any) => o.status === "pending");
    const revenue = complete.reduce((s: number, o: any) => s + Number(o.price || 0), 0);
    const total = orders.length;
    const cancelRate = total ? (cancelled.length / total) * 100 : 0;
    const avg = complete.length ? revenue / complete.length : 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todaySignups = profiles.filter((p: any) => new Date(p.created_at) >= today).length;

    const monthLabelsBn = [
      "জানু",
      "ফেব্রু",
      "মার্চ",
      "এপ্রিল",
      "মে",
      "জুন",
      "জুলাই",
      "আগস্ট",
      "সেপ্ট",
      "অক্টো",
      "নভে",
      "ডিসে",
    ];
    const monthLabelsEn = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const nowD = new Date();
    const monthlyArr: { m: string; v: number }[] = [];
    for (let i = 8; i >= 0; i--) {
      const d = new Date(nowD.getFullYear(), nowD.getMonth() - i, 1);
      const next = new Date(nowD.getFullYear(), nowD.getMonth() - i + 1, 1);
      const v = complete
        .filter((o: any) => {
          const dt = new Date(o.created_at);
          return dt >= d && dt < next;
        })
        .reduce((s: number, o: any) => s + Number(o.price || 0), 0);
      monthlyArr.push({
        m: (lang === "bn" ? monthLabelsBn : monthLabelsEn)[d.getMonth()],
        v: Math.round(v),
      });
    }

    const dayLabelsBn = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"];
    const dayLabelsEn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const weeklyArr: { d: string; a: number; b: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const next = new Date(d);
      next.setDate(next.getDate() + 1);
      const dayOrders = orders.filter((o: any) => {
        const dt = new Date(o.created_at);
        return dt >= d && dt < next;
      });
      const sales = dayOrders
        .filter((o: any) => o.status === "complete")
        .reduce((s: number, o: any) => s + Number(o.price || 0), 0);
      const returns = dayOrders
        .filter((o: any) => o.status === "cancelled")
        .reduce((s: number, o: any) => s + Number(o.price || 0), 0);
      weeklyArr.push({
        d: (lang === "bn" ? dayLabelsBn : dayLabelsEn)[d.getDay()],
        a: Math.round(sales),
        b: Math.round(returns),
      });
    }

    const profileMap = new Map(profiles.map((p: any) => [p.id, p.name || p.email || "—"]));
    const statusMap: Record<string, string> = {
      complete: "সফল",
      processing: "চলমান",
      pending: "অপেক্ষমান",
      cancelled: "বাতিল",
    };
    setRecent(
      // BUG-3: rowKey-তে পুরো id ব্যবহার করো — ছাঁটা `#ORD-TEST` দিয়ে
      // ৩টি অর্ডারের key এক হয়ে যেত। ডিসপ্লে টেক্সট আলাদা ফিল্ডে থাকে।
      orders.slice(0, 8).map((o: any, i: number) => ({
        id: String(o.id ?? `order-${i}`),
        displayId: `#${String(o.id ?? "").slice(0, 8).toUpperCase()}`,
        name: profileMap.get(o.user_id) || "—",
        item: `${o.product_name || "—"}${o.package_label ? " • " + o.package_label : ""}`,
        amount: `৳ ${Number(o.price || 0).toFixed(2)}`,
        status: statusMap[o.status] || o.status,
        created_at: o.created_at,
      })),
    );

    // সেরা প্রোডাক্ট — সম্পন্ন অর্ডার থেকে আয় অনুযায়ী (আসল ডেটা)
    const byProduct = new Map<string, { revenue: number; count: number }>();
    complete.forEach((o: any) => {
      const name = o.product_name || "—";
      const cur = byProduct.get(name) ?? { revenue: 0, count: 0 };
      cur.revenue += Number(o.price || 0);
      cur.count += 1;
      byProduct.set(name, cur);
    });
    setTopProducts(
      [...byProduct.entries()]
        .map(([name, v]) => ({ name, revenue: Math.round(v.revenue), count: v.count }))
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5),
    );

    // কম স্টক — আসল products টেবিল থেকে
    setLowStock(
      stockRows
        .filter((p: any) => Number(p.stock ?? 0) <= Number(p.low_stock_threshold ?? 5))
        .map((p: any) => ({
          id: String(p.id),
          name: p.name || "—",
          stock: Number(p.stock ?? 0),
          threshold: Number(p.low_stock_threshold ?? 5),
        }))
        .sort((a, b) => a.stock - b.stock)
        .slice(0, 6),
    );

    // সাম্প্রতিক অ্যাকটিভিটি — নতুন অর্ডার + নতুন সাইন-আপ (আসল ডেটা)
    const orderActs: ActivityItem[] = orders.slice(0, 8).map((o: any) => ({
      id: `o-${o.id}`,
      kind: "order" as const,
      title: `${profileMap.get(o.user_id) || "—"} — ${o.product_name || "—"}`,
      detail: `৳ ${Number(o.price || 0).toFixed(0)} · ${statusMap[o.status] || o.status}`,
      created_at: o.created_at,
    }));
    const signupActs: ActivityItem[] = (profiles as any[])
      .filter((p: any) => p.created_at && !isNaN(+new Date(p.created_at)))
      .slice()
      .sort((a: any, b: any) => +new Date(b.created_at) - +new Date(a.created_at))
      .slice(0, 8)
      .map((p: any) => ({
        id: `u-${p.id}`,
        kind: "signup" as const,
        title: p.name || p.email || "—",
        detail: t("নতুন অ্যাকাউন্ট খুলেছেন", "Signed up"),
        created_at: p.created_at,
      }));
    setActivity(
      [...orderActs, ...signupActs]
        .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
        .slice(0, 8),
    );

    setStats({
      totalRevenue: revenue,
      orderCount: total,
      userCount: profiles.length,
      cancelRate,
      productCount,
      activeOffers,
      pendingOrders: pending.length,
      completeOrders: complete.length,
      cancelledOrders: cancelled.length,
      processingOrders: processing.length,
      avgOrder: avg,
      todaySignups,
    });
    setMonthly(monthlyArr);
    setWeekly(weeklyArr);
    setLoading(false);
    if (serverPendingLogs !== null) {
      setPendingFailed(false);
      setPendingApprovals(
        serverPendingLogs.slice(0, 5).map((l: any) => ({
          id: String(l.id),
          amount: l.amount != null ? Number(l.amount) : null,
          method: l.payment_method ?? null,
          trx: l.customer_submitted_trx_id ?? l.sms_trx_id ?? null,
          created_at: l.created_at,
        })),
      );
    } else {
      try {
        const logs = (await listPaymentVerificationLogs()) as any[];
        setPendingFailed(false);
        setPendingApprovals(
          (logs ?? [])
            .filter((l: any) => l.status === "pending")
            .slice(0, 5)
            .map((l: any) => ({
              id: String(l.id),
              amount: l.amount != null ? Number(l.amount) : null,
              method: l.payment_method ?? null,
              trx: l.customer_submitted_trx_id ?? l.sms_trx_id ?? null,
              created_at: l.created_at,
            })),
        );
      } catch {
        setPendingFailed(true);
        setPendingApprovals([]);
      }
    }
  };

  useEffect(() => {
    if (!session) return;
    load();
  }, [lang, isBearerAdmin, session]);
  useAdminRealtime(["orders", "profiles", "products", "offers"], load);

  const totalStatusOrders =
    stats.completeOrders + stats.processingOrders + stats.cancelledOrders + stats.pendingOrders;
  const pieData = [
    { name: t("সফল", "Complete"), value: stats.completeOrders, color: "oklch(0.55 0.22 25)" },
    {
      name: t("চলমান", "Processing"),
      value: stats.processingOrders,
      color: "oklch(0.86 0.10 25)",
    },
    { name: t("অপেক্ষমান", "Pending"), value: stats.pendingOrders, color: "oklch(0.86 0.12 90)" },
    { name: t("বাতিল", "Cancelled"), value: stats.cancelledOrders, color: "oklch(0.62 0.01 260)" },
  ];
  const successPct = totalStatusOrders
    ? Math.round((stats.completeOrders / totalStatusOrders) * 100)
    : 0;

  return (
    <>
      <PageHeader
        bn="ড্যাশবোর্ড"
        en="Dashboard"
        description="আজকের ব্যবসার সারসংক্ষেপ এক নজরে"
        descriptionEn="Your business at a glance"
      />
      <section className="admin-stagger grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <AStat
          label={t("মোট আয়", "Total Revenue")}
          value={`৳ ${stats.totalRevenue.toFixed(2)}`}
          delta={t("সম্পন্ন অর্ডার থেকে", "From complete orders")}
          deltaTone="neutral"
          icon={<Banknote className="h-5 w-5" />}
          spark={monthly.map((m) => m.v)}
        />
        <AStat
          label={t("মোট অর্ডার", "Total Orders")}
          value={String(stats.orderCount)}
          delta={`${stats.completeOrders} ${t("সফল", "complete")} · ${stats.pendingOrders} ${t("অপেক্ষমান", "pending")}`}
          deltaTone="neutral"
          icon={<ShoppingBag className="h-5 w-5" />}
          spark={weekly.map((w) => w.a + w.b)}
          sparkColor="#0284c7"
        />
        <AStat
          label={t("মোট গ্রাহক", "Total Users")}
          value={String(stats.userCount)}
          delta={`${stats.todaySignups} ${t("আজ নতুন", "new today")}`}
          deltaTone="up"
          icon={<Users className="h-5 w-5" />}
        />
        <AStat
          label={t("বাতিল হার", "Cancel Rate")}
          value={`${stats.cancelRate.toFixed(1)}%`}
          delta={`${stats.cancelledOrders} ${t("বাতিল", "cancelled")}`}
          deltaTone={stats.cancelRate > 20 ? "down" : "neutral"}
          icon={<XCircle className="h-5 w-5" />}
          sparkColor="#e11d48"
        />
      </section>

      {/* দ্রুত কাজ — আসল পেজগুলোর লিঙ্ক */}
      <SectionHeader bn="দ্রুত কাজ" en="Quick Actions" />
      <section className="admin-stagger grid gap-3 sm:grid-cols-3">
        {[
          {
            to: "/admin/products",
            icon: <Package className="h-5 w-5" />,
            bn: "প্রোডাক্ট যোগ করুন",
            en: "Add Product",
            descBn: "নতুন পণ্য যোগ ও দাম ঠিক করুন",
            descEn: "Add a product and set its price",
          },
          {
            to: "/admin/users",
            icon: <UserPlus className="h-5 w-5" />,
            bn: "ইউজার যোগ করুন",
            en: "Add User",
            descBn: "নতুন গ্রাহক অ্যাকাউন্ট তৈরি করুন",
            descEn: "Create a new customer account",
          },
          {
            to: "/admin/add-money",
            icon: <Banknote className="h-5 w-5" />,
            bn: "টাকা যোগ করুন",
            en: "Add Money",
            descBn: "গ্রাহকের ওয়ালেটে ব্যালান্স দিন",
            descEn: "Credit a customer's wallet",
          },
        ].map((a) => (
          <Link
            key={a.to}
            to={a.to as never}
            className="group flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgb(15_23_42/0.04)] transition-all hover:-translate-y-0.5 hover:shadow-md"
          >
            <span className="icon-tile-3d grid h-11 w-11 shrink-0 place-items-center rounded-xl">
              {a.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{lang === "bn" ? a.bn : a.en}</span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                {lang === "bn" ? a.descBn : a.descEn}
              </span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </section>

      {/* পেমেন্ট যাচাই — অপেক্ষমাণ অনুমোদন */}
      <APanel
        title={t("অপেক্ষমাণ পেমেন্ট অনুমোদন", "Pending payment approvals")}
        subtitle={t("যাচাইয়ের অপেক্ষায় থাকা পেমেন্ট — এক ক্লিকে যাচাই পেজে যান", "Payments waiting for verification")}
        actions={
          <Link to={"/admin/payment-verification" as never}>
            <AButton variant="outline" size="sm">
              {t("সব দেখুন", "View all")} <ArrowRight className="h-3.5 w-3.5" />
            </AButton>
          </Link>
        }
      >
        {pendingFailed ? (
          <p className="py-2 text-sm text-muted-foreground">
            {t(
              "লোকাল মোডে যাচাই লগ দেখা যায় না (গার্ড করা সার্ভার ফাংশন)। আসল Supabase-এ এখানে অপেক্ষমাণ পেমেন্ট দেখাবে।",
              "Verification logs are not available in local mode. They will appear here with a real Supabase connection.",
            )}
          </p>
        ) : pendingApprovals.length ? (
          <ul className="space-y-2">
            {pendingApprovals.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.05] px-3.5 py-3"
              >
                <TriangleAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    ৳ {p.amount != null ? p.amount.toFixed(2) : "—"}
                    {p.method ? ` · ${p.method}` : ""}
                  </span>
                  <span className="block truncate font-mono text-[11px] text-muted-foreground">
                    {p.trx ?? "—"}
                  </span>
                </span>
                <Link to={"/admin/payment-verification" as never}>
                  <AButton variant="subtle" size="sm">
                    {t("যাচাই করুন", "Verify")}
                  </AButton>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-2 text-sm text-muted-foreground">
            {t("কোনো অপেক্ষমাণ পেমেন্ট নেই।", "No pending payments.")}
          </p>
        )}
      </APanel>

      <section className="admin-stagger grid gap-4 xl:grid-cols-3">
        <GlassCard
          bn="আয় প্রবণতা"
          en="Revenue (last 9 months)"
          className="xl:col-span-2 transition-all hover:-translate-y-0.5 hover:shadow-lg"
          actions={
            <button
              onClick={load}
              className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          }
        >
          <div className="mb-3">
            <div className="text-3xl font-bold tracking-tight md:text-4xl">
              ৳ {stats.totalRevenue.toFixed(2)}
            </div>
            <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <ArrowUpRight className="h-3 w-3" />{" "}
              {t("সম্পন্ন অর্ডার থেকে", "From complete orders")}
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthly} margin={{ left: -20, right: 8, top: 8 }}>
                <defs>
                  <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="oklch(0.75 0.12 25)" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="oklch(0.75 0.12 25)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 6"
                  stroke="oklch(0.85 0.01 260 / 0.6)"
                  vertical={false}
                />
                <XAxis
                  dataKey="m"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "oklch(0.55 0.02 260)", fontSize: 11 }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "oklch(0.55 0.02 260)", fontSize: 11 }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 16,
                    border: "1px solid oklch(1 0 0 / 0.6)",
                    background: "oklch(1 0 0 / 0.9)",
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="v"
                  stroke="oklch(0.55 0.22 25)"
                  strokeWidth={2.5}
                  fill="url(#g1)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard bn="অর্ডার স্ট্যাটাস" en="Order Status"
          className="transition-all hover:-translate-y-0.5 hover:shadow-lg"
        >
          <div className="relative h-48">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieData}
                  innerRadius={55}
                  outerRadius={80}
                  paddingAngle={4}
                  dataKey="value"
                  stroke="none"
                >
                  {pieData.map((e, i) => (
                    <Cell key={i} fill={e.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <div className="text-center">
                <div className="text-2xl font-bold tracking-tight">{successPct}%</div>
                <div className="text-[11px] text-muted-foreground">{t("সফল", "Success")}</div>
              </div>
            </div>
          </div>
          <div className="mt-3 space-y-2">
            {pieData.map((s) => (
              <div key={s.name} className="flex items-center gap-2 text-xs">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                <span className="text-muted-foreground">{s.name}</span>
                <span className="ml-auto font-semibold">{s.value}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      </section>

      <section className="admin-stagger grid gap-4 xl:grid-cols-3">
        <GlassCard bn="৭ দিনের বিক্রয়" en="Last 7 days" className="xl:col-span-2 transition-all hover:-translate-y-0.5 hover:shadow-lg">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weekly} margin={{ left: -20, right: 4, top: 8 }}>
                <CartesianGrid
                  strokeDasharray="3 6"
                  stroke="oklch(0.85 0.01 260 / 0.6)"
                  vertical={false}
                />
                <XAxis
                  dataKey="d"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "oklch(0.55 0.02 260)", fontSize: 11 }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "oklch(0.55 0.02 260)", fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ fill: "oklch(0.9 0.01 260 / 0.4)" }}
                  contentStyle={{
                    borderRadius: 16,
                    border: "1px solid oklch(1 0 0 / 0.6)",
                    background: "oklch(1 0 0 / 0.9)",
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="a" fill="oklch(0.55 0.22 25)" radius={[8, 8, 4, 4]} />
                <Bar dataKey="b" fill="oklch(0.80 0.01 260)" radius={[8, 8, 4, 4]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex items-center gap-4 text-xs">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[oklch(0.55_0.22_25)]" />{" "}
              {t("বিক্রয় (৳)", "Sales (৳)")}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[oklch(0.80_0.01_260)]" />{" "}
              {t("বাতিল (৳)", "Cancelled (৳)")}
            </span>
          </div>
        </GlassCard>

        <GlassCard bn="দ্রুত পরিসংখ্যান" en="Quick Stats"
          className="transition-all hover:-translate-y-0.5 hover:shadow-lg"
        >
          <ul className="space-y-3 text-sm">
            {[
              {
                bn: "গড় অর্ডার মূল্য",
                en: "Avg. Order Value",
                v: `৳ ${stats.avgOrder.toFixed(2)}`,
              },
              { bn: "নতুন সাইন-আপ (আজ)", en: "New Sign-ups Today", v: String(stats.todaySignups) },
              { bn: "মোট পণ্য", en: "Total Products", v: String(stats.productCount) },
              { bn: "পেন্ডিং অর্ডার", en: "Pending Orders", v: String(stats.pendingOrders) },
              { bn: "সক্রিয় অফার", en: "Active Offers", v: String(stats.activeOffers) },
            ].map((r) => (
              <li
                key={r.en}
                className="flex items-center justify-between rounded-xl bg-muted/60 px-3 py-2.5"
              >
                <div>
                  <div className="font-semibold">{lang === "bn" ? r.bn : r.en}</div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    {lang === "bn" ? r.en : r.bn}
                  </div>
                </div>
                <div className="text-base font-bold">{r.v}</div>
              </li>
            ))}
          </ul>
        </GlassCard>
      </section>

      <section className="admin-stagger grid gap-4 xl:grid-cols-3">
        <GlassCard
          bn="সেরা প্রোডাক্ট"
          en="Top Products"
          className="transition-all hover:-translate-y-0.5 hover:shadow-lg"
          actions={
            <Link to={"/admin/products" as never} className="text-xs font-semibold text-primary hover:underline">
              {t("সব দেখুন", "View all")}
            </Link>
          }
        >
          {topProducts.length ? (
            <ul className="space-y-3">
              {topProducts.map((p, i) => {
                const max = topProducts[0]?.revenue || 1;
                return (
                  <li key={p.name} className="flex items-center gap-3">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-muted text-xs font-bold">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{p.name}</span>
                      <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-gradient-to-r from-[#ED1C24] to-[#FF6B6B]"
                          style={{ width: `${Math.max(6, Math.round((p.revenue / max) * 100))}%` }}
                        />
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-bold">৳ {p.revenue.toLocaleString()}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {p.count} {t("অর্ডার", "orders")}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("এখনো কোনো সম্পন্ন অর্ডার নেই।", "No completed orders yet.")}
            </p>
          )}
        </GlassCard>

        <GlassCard
          bn="কম স্টক সতর্কতা"
          en="Low-Stock Alerts"
          className="border-amber-500/30 transition-all hover:-translate-y-0.5 hover:shadow-lg"
          actions={
            <Link to={"/admin/inventory" as never} className="text-xs font-semibold text-primary hover:underline">
              {t("ইনভেন্টরি", "Inventory")}
            </Link>
          }
        >
          {lowStock.length ? (
            <ul className="space-y-2.5">
              {lowStock.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2.5">
                  <TriangleAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
                  <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                    {p.stock} / {p.threshold}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("সব প্রোডাক্টের স্টক ঠিক আছে।", "All product stock levels are OK.")}
            </p>
          )}
        </GlassCard>

        <GlassCard
          bn="সাম্প্রতিক অ্যাকটিভিটি"
          en="Recent Activity"
          className="transition-all hover:-translate-y-0.5 hover:shadow-lg"
          actions={
            <Link to={"/admin/activity" as never} className="text-xs font-semibold text-primary hover:underline">
              {t("সব দেখুন", "View all")}
            </Link>
          }
        >
          {activity.length ? (
            <ul className="space-y-3">
              {activity.map((a) => (
                <li key={a.id} className="flex items-start gap-3">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${a.kind === "order" ? "bg-[#ED1C24]/10 text-[#ED1C24] dark:text-red-300" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}`}>
                    {a.kind === "order" ? <ShoppingBag className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{a.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{a.detail}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {isNaN(+new Date(a.created_at))
                      ? "—"
                      : new Date(a.created_at).toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short" })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("এখনো কোনো অ্যাকটিভিটি নেই।", "No activity yet.")}
            </p>
          )}
        </GlassCard>
      </section>

      <GlassCard bn="সাম্প্রতিক অর্ডার" en="Recent Orders"
        className="transition-all hover:-translate-y-0.5 hover:shadow-lg"
        >
        <DataTable<RecentOrder>
          rowKey={(r) => r.id}
          columns={[
            {
              key: "id",
              label: "অর্ডার / Order",
              render: (r) => (
                <span className="font-mono text-xs text-muted-foreground">{r.displayId}</span>
              ),
            },
            {
              key: "name",
              label: "গ্রাহক / Customer",
              render: (r) => <span className="font-semibold">{r.name}</span>,
            },
            {
              key: "item",
              label: "পণ্য / Item",
              hideOnMobile: true,
              render: (r) => <span className="text-muted-foreground">{r.item}</span>,
            },
            {
              key: "amount",
              label: "মূল্য / Amount",
              render: (r) => <span className="font-semibold">{r.amount}</span>,
            },
            {
              key: "status",
              label: "স্ট্যাটাস / Status",
              render: (r) => <StatusPill status={r.status} />,
            },
          ]}
          rows={recent}
        />
        {!recent.length && !loading && (
          <div className="py-8 text-center text-sm text-muted-foreground">
            {t("এখনো কোনো অর্ডার নেই।", "No orders yet.")}
          </div>
        )}
      </GlassCard>
    </>
  );
}
