import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { jsPDF } from "jspdf";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, FileDown, Printer, RefreshCw } from "lucide-react";
import { DataTable, GlassCard, PageHeader, StatusPill, downloadCsv } from "@/components/dashboard/ui";
import { AButton, ASegmented, AStat } from "@/components/admin/controls";
import { useLang } from "@/lib/lang";
import { supabase } from "@/integrations/supabase/client";

type ReportOrder = { id: string; product_name: string; package_label: string; status: string; payment_status: string; payment_method: string; price: number; created_at: string };
const COLORS = ["#ED1C24", "#0284c7", "#7c3aed", "#f59e0b", "#10b981", "#f43f5e"];

export function AdminReportsPage() {
  const { lang, t } = useLang();
  const [days, setDays] = useState(30);
  const now = new Date();
  const start = new Date(now); start.setDate(start.getDate() - (days - 1)); start.setHours(0, 0, 0, 0);
  const previousStart = new Date(start); previousStart.setDate(previousStart.getDate() - days);
  const query = useQuery({ queryKey: ["admin-report-data", days], staleTime: 30_000, queryFn: async () => {
    const [{ data, error }, profiles] = await Promise.all([
      supabase.from("orders").select("id,product_name,package_label,status,payment_status,payment_method,price,created_at").gte("created_at", previousStart.toISOString()).order("created_at", { ascending: true }).range(0, 4999),
      supabase.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", start.toISOString()).lte("created_at", now.toISOString()),
    ]);
    if (error) throw new Error(error.message);
    if (profiles.error) throw new Error(profiles.error.message);
    return { orders: (data ?? []) as ReportOrder[], newUsers: profiles.count ?? 0 };
  }});
  const orders = query.data?.orders ?? [];
  const current = useMemo(() => orders.filter((order) => new Date(order.created_at) >= start), [orders, start.getTime()]);
  const previous = useMemo(() => orders.filter((order) => new Date(order.created_at) < start), [orders, start.getTime()]);
  const completed = current.filter((order) => order.status === "complete");
  const previousCompleted = previous.filter((order) => order.status === "complete");
  const revenue = completed.reduce((sum, order) => sum + Number(order.price || 0), 0);
  const previousRevenue = previousCompleted.reduce((sum, order) => sum + Number(order.price || 0), 0);
  const growth = (value: number, before: number) => before ? `${value >= before ? "+" : ""}${(((value - before) / before) * 100).toFixed(1)}%` : value ? t("নতুন", "New") : "0%";
  const chart = useMemo(() => {
    const periods = days === 90 ? 13 : days;
    return Array.from({ length: periods }, (_, index) => {
      const from = new Date(start); from.setDate(from.getDate() + index * (days === 90 ? 7 : 1));
      const to = new Date(from); to.setDate(to.getDate() + (days === 90 ? 7 : 1));
      const value = current.filter((order) => new Date(order.created_at) >= from && new Date(order.created_at) < to && order.status === "complete").reduce((sum, order) => sum + Number(order.price || 0), 0);
      return { label: days === 90 ? (lang === "bn" ? `সপ্তাহ ${index + 1}` : `Week ${index + 1}`) : from.toLocaleDateString(lang === "bn" ? "bn-BD" : "en-US", { month: "short", day: "numeric" }), revenue: Math.round(value) };
    });
  }, [current, days, lang, start.getTime()]);
  const gateways = useMemo(() => {
    const totals = new Map<string, number>();
    completed.forEach((order) => { const name = order.payment_method || t("অন্যান্য", "Other"); totals.set(name, (totals.get(name) ?? 0) + Number(order.price || 0)); });
    return [...totals].map(([name, value]) => ({ name, value: Math.round(value) }));
  }, [completed, lang]);
  const popular = useMemo(() => {
    const totals = new Map<string, number>();
    completed.forEach((order) => totals.set(order.product_name || "—", (totals.get(order.product_name || "—") ?? 0) + 1));
    return [...totals].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 6);
  }, [completed]);
  const exportCsv = () => { if (current.length) downloadCsv(current, `jineshop-report-${days}d.csv`); };
  const exportPdf = () => {
    const pdf = new jsPDF();
    pdf.setFontSize(18); pdf.text("JineShop — Business report", 14, 20);
    pdf.setFontSize(10); pdf.text(`Period: ${days} days`, 14, 29); pdf.text(`Completed revenue: BDT ${revenue.toFixed(2)}`, 14, 36); pdf.text(`Orders: ${current.length}  |  New users: ${query.data?.newUsers ?? 0}`, 14, 43);
    let y = 55; pdf.setFontSize(9); pdf.text("Date", 14, y); pdf.text("Product", 48, y); pdf.text("Status", 130, y); pdf.text("Amount", 165, y); y += 6;
    current.slice(-35).reverse().forEach((order) => { if (y > 280) return; pdf.text(new Date(order.created_at).toLocaleDateString("en-US"), 14, y); pdf.text(String(order.product_name || "").slice(0, 38), 48, y); pdf.text(order.status, 130, y); pdf.text(`BDT ${Number(order.price).toFixed(2)}`, 165, y); y += 6; });
    pdf.save(`jineshop-report-${days}d.pdf`);
  };

  return <>
    <PageHeader bn="রিপোর্ট ও অ্যানালিটিক্স" en="Reports & Analytics" description="আপনার দোকানের বাস্তব অর্ডার ডেটা থেকে রিপোর্ট।" descriptionEn="Reports powered by real shop order data." actions={<>
      <ASegmented value={String(days)} onChange={(v) => setDays(Number(v))} options={[{ value: "7", label: `7 ${t("দিন", "days")}` }, { value: "30", label: `30 ${t("দিন", "days")}` }, { value: "90", label: `90 ${t("দিন", "days")}` }]} />
      <AButton variant="outline" size="sm" onClick={() => void query.refetch()} aria-label={t("রিফ্রেশ", "Refresh")}><RefreshCw className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} /></AButton>
    </>} />
    {query.error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{String(query.error.message)} <button onClick={() => void query.refetch()} className="ml-2 font-semibold underline">{t("আবার চেষ্টা করুন", "Retry")}</button></div>}
    <section className="grid grid-cols-2 gap-3 xl:grid-cols-4"><AStat label={t("নিট বিক্রয়", "Completed revenue")} value={`৳ ${revenue.toFixed(2)}`} delta={growth(revenue, previousRevenue)} deltaTone={revenue >= previousRevenue ? "up" : "down"} /><AStat label={t("মোট অর্ডার", "Orders")} value={String(current.length)} delta={growth(current.length, previous.length)} deltaTone={current.length >= previous.length ? "up" : "down"} /><AStat label={t("নতুন ব্যবহারকারী", "New users")} value={String(query.data?.newUsers ?? 0)} /><AStat label={t("বাতিল অর্ডার", "Cancelled orders")} value={String(current.filter((order) => order.status === "cancelled").length)} /></section>
    <section className="grid gap-4 xl:grid-cols-3">
      <GlassCard bn="বিক্রির প্রবণতা" en="Sales trend" className="xl:col-span-2" actions={<div className="flex gap-2"><AButton variant="outline" size="sm" onClick={exportCsv} aria-label="CSV"><Download className="h-3.5 w-3.5" /></AButton><AButton variant="outline" size="sm" onClick={exportPdf} aria-label="PDF"><FileDown className="h-3.5 w-3.5" /></AButton><AButton variant="outline" size="sm" onClick={() => window.print()} aria-label={t("প্রিন্ট", "Print")}><Printer className="h-3.5 w-3.5" /></AButton></div>}>
        {query.isLoading ? <div className="h-64 animate-pulse rounded-xl bg-muted"/> : <div className="h-64"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chart} margin={{ left: -18, right: 8, top: 10 }}><defs><linearGradient id="reportSales" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ED1C24" stopOpacity={0.24}/><stop offset="100%" stopColor="#ED1C24" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="var(--border)" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}/><YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}/><Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--foreground)" }}/><Area dataKey="revenue" name={t("বিক্রয়", "Sales")} type="monotone" stroke="#ED1C24" strokeWidth={2.5} fill="url(#reportSales)"/></AreaChart></ResponsiveContainer></div>}
      </GlassCard>
      <GlassCard bn="গেটওয়ে অনুযায়ী আয়" en="Revenue by gateway">
        {!gateways.length && !query.isLoading && <p className="py-8 text-center text-sm text-muted-foreground">{t("এই সময়ে সম্পন্ন পেমেন্ট নেই", "No completed payments in this period")}</p>}
        <div className="h-48"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={gateways} dataKey="value" nameKey="name" innerRadius={48} outerRadius={74} paddingAngle={3}>{gateways.map((item, index) => <Cell key={item.name} fill={COLORS[index % COLORS.length]}/>)}</Pie><Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--foreground)" }}/></PieChart></ResponsiveContainer></div>
        <div className="space-y-2">{gateways.map((entry, index) => <div key={entry.name} className="flex items-center gap-2 text-xs"><span className="h-2 w-2 rounded-full" style={{ background: COLORS[index % COLORS.length] }}/><span className="min-w-0 flex-1 truncate text-muted-foreground">{entry.name}</span><span className="font-semibold tabular-nums">৳ {entry.value.toLocaleString()}</span></div>)}</div>
      </GlassCard>
    </section>
    <section className="grid gap-4 xl:grid-cols-2">
      <GlassCard bn="জনপ্রিয় পণ্য" en="Popular products"><div className="h-56"><ResponsiveContainer width="100%" height="100%"><BarChart data={popular} layout="vertical" margin={{ left: 6, right: 16 }}><CartesianGrid stroke="var(--border)" strokeDasharray="3 5" horizontal={false}/><XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false}/><YAxis type="category" dataKey="name" width={112} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}/><Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--foreground)" }}/><Bar dataKey="count" name={t("অর্ডার", "Orders")} fill="#ED1C24" radius={[0, 6, 6, 0]}/></BarChart></ResponsiveContainer></div></GlassCard>
      <GlassCard bn="সাম্প্রতিক রিপোর্ট অর্ডার" en="Recent report orders" actions={<button onClick={exportCsv} className="inline-flex items-center gap-1 text-xs font-semibold text-primary"><Download className="h-3.5 w-3.5"/> CSV</button>}><DataTable<ReportOrder> rowKey={(row) => row.id} rows={current.slice(-8).reverse()} loading={query.isLoading} columns={[{ key: "id", label: t("অর্ডার", "Order"), render: (row) => <span className="font-mono text-xs">{row.id.slice(0, 8)}</span> }, { key: "product_name", label: t("প্রোডাক্ট", "Product") }, { key: "price", label: t("মূল্য", "Amount"), render: (row) => <span className="font-semibold">৳ {Number(row.price).toFixed(2)}</span> }, { key: "status", label: t("অবস্থা", "Status"), render: (row) => <StatusPill status={row.status} /> }]} /></GlassCard>
    </section>
  </>;
}
