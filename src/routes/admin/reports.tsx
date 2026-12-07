import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AButton, APageHeader, ASelect, ASegmented, AStat } from "@/components/admin/controls";
import { GlassCard } from "@/components/dashboard/ui";
import { useLang } from "@/lib/lang";
import { Download, FileBarChart, Printer } from "lucide-react";
import { AdminReportsPage } from "@/components/dashboard/admin-reports";

export const Route = createFileRoute("/admin/reports")({
  head: () => ({ meta: [{ title: "Reports — Analytics" }] }),
  component: AdminReportsPage,
});

// NOTE: the live route above renders AdminReportsPage from
// src/components/dashboard/admin-reports.tsx (outside this file's scope —
// its own 7/30/90-day pill buttons are untouched here). ReportsPage below is
// the in-file legacy view, kept for reference and converted to the v3
// controls: range via ASegmented, chart metric via ASelect.
function ReportsPage() {
  const { lang, t } = useLang();
  const [range, setRange] = useState<"7" | "30" | "90">("30");
  const [metric, setMetric] = useState<"revenue" | "orders" | "users">("revenue");
  const months =
    lang === "bn"
      ? [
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
        ]
      : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const allRevenue = months.map((m, i) => ({
    m,
    revenue: 20 + Math.round(Math.sin(i / 2) * 15 + i * 4),
    orders: 12 + Math.round(Math.cos(i / 2) * 8 + i * 3),
    users: 40 + i * 6,
  }));
  const revenue = allRevenue.slice(0, range === "7" ? 7 : range === "30" ? 12 : 12);

  return (
    <>
      <APageHeader
        crumbs={[{ label: "Admin" }, { label: "Reports" }]}
        title="Reports & Analytics"
        description="আপনার ব্যবসার সম্পূর্ণ চিত্র এক জায়গায়।"
        actions={
          <>
            <ASegmented
              value={range}
              onChange={setRange}
              options={[
                { value: "7", label: t("৭ দিন", "7 days") },
                { value: "30", label: t("৩০ দিন", "30 days") },
                { value: "90", label: t("৯০ দিন", "90 days") },
              ]}
            />
            <AButton variant="outline" size="sm">
              <Printer className="h-3.5 w-3.5" /> {t("প্রিন্ট", "Print")}
            </AButton>
            <AButton size="sm">
              <Download className="h-3.5 w-3.5" /> {t("রিপোর্ট ডাউনলোড", "Download Report")}
            </AButton>
          </>
        }
      />

      <section className="admin-stagger grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <AStat label={t("বার্ষিক আয়", "Yearly Revenue")} value={t("৳ ৪৮.২ লক্ষ", "৳ 48.2 L")} delta="+18.2%" deltaTone="up" />
        <AStat label={t("মোট অর্ডার", "Total Orders")} value={t("১২,৪১০", "12,410")} delta="+9.8%" deltaTone="up" />
        <AStat label={t("নতুন গ্রাহক", "New Customers")} value={t("৩,২১৭", "3,217")} delta="+6.4%" deltaTone="up" />
        <AStat label={t("রিফান্ড", "Refunds")} value={t("১১৪", "114")} delta="−1.1%" deltaTone="down" />
      </section>

      <section className="admin-stagger grid gap-4 xl:grid-cols-3">
        <GlassCard
          bn="আয় প্রবণতা"
          en="Revenue Trend"
          className="xl:col-span-2"
          actions={
            <div className="w-44">
              <ASelect
                value={metric}
                onChange={(v) => setMetric(v as "revenue" | "orders" | "users")}
                options={[
                  { value: "revenue", label: t("আয়", "Revenue") },
                  { value: "orders", label: t("অর্ডার", "Orders") },
                  { value: "users", label: t("গ্রাহক", "Customers") },
                ]}
              />
            </div>
          }
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={revenue} margin={{ left: -20, right: 8, top: 8 }}>
                <defs>
                  <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ED1C24" stopOpacity={0.55} />
                    <stop offset="100%" stopColor="#ED1C24" stopOpacity={0} />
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
                  dataKey={metric}
                  stroke="#ED1C24"
                  strokeWidth={2.5}
                  fill="url(#rev)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard bn="গ্রাহক বৃদ্ধি" en="User Growth">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={revenue} margin={{ left: -20, right: 8, top: 8 }}>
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
                <Line
                  type="monotone"
                  dataKey="users"
                  stroke="oklch(0.7 0.14 200)"
                  strokeWidth={2.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </section>

      <GlassCard bn="অর্ডার তুলনা" en="Orders Comparison">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={revenue} margin={{ left: -20, right: 8, top: 8 }}>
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
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar
                dataKey="orders"
                name={t("অর্ডার", "Orders")}
                fill="#ED1C24"
                radius={[8, 8, 4, 4]}
              />
              <Bar
                dataKey="revenue"
                name={t("আয়", "Revenue")}
                fill="oklch(0.82 0.10 25)"
                radius={[8, 8, 4, 4]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </GlassCard>

      <GlassCard bn="উপলব্ধ রিপোর্টসমূহ" en="Available Reports">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[
            {
              bn: "বিক্রয় রিপোর্ট",
              en: "Sales Report",
              desc: t("দৈনিক, সাপ্তাহিক ও মাসিক ভিত্তিক।", "Daily, weekly and monthly breakdown."),
            },
            {
              bn: "গ্রাহক রিপোর্ট",
              en: "Customer Report",
              desc: t("নতুন ও ফিরে আসা গ্রাহক।", "New and returning customers."),
            },
            {
              bn: "পণ্য রিপোর্ট",
              en: "Product Report",
              desc: t("সেরা বিক্রিত পণ্য।", "Top selling products."),
            },
            {
              bn: "পেমেন্ট রিপোর্ট",
              en: "Payment Report",
              desc: t("সব পেমেন্ট পদ্ধতি।", "All payment methods."),
            },
            {
              bn: "রিফান্ড রিপোর্ট",
              en: "Refund Report",
              desc: t("রিফান্ড ও বাতিল।", "Refunds and cancellations."),
            },
            {
              bn: "অফার পারফরমেন্স",
              en: "Offer Performance",
              desc: t("অফার-ভিত্তিক আয়।", "Revenue by offer."),
            },
          ].map((r) => (
            <div key={r.en} className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ED1C24]/10 text-[#ED1C24] dark:text-red-300">
                <FileBarChart className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{lang === "bn" ? r.bn : r.en}</div>
                <div className="text-[11px] text-muted-foreground">{r.desc}</div>
              </div>
              <button className="text-xs font-semibold text-[#ED1C24] hover:underline dark:text-red-300">
                {t("দেখুন", "View")}
              </button>
            </div>
          ))}
        </div>
      </GlassCard>
    </>
  );
}
