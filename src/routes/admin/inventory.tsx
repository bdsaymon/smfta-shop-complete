import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownToLine, ArrowUpFromLine, Boxes, ChevronLeft, ChevronRight, PackageSearch, AlertTriangle } from "lucide-react";
import { z } from "zod";
import { toast } from "sonner";
import { DataTable, GlassCard, PageHeader } from "@/components/dashboard/ui";
import { AModal, AButton, AInput, ATextarea, AField, ABadge, ASegmented } from "@/components/admin/controls";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useLang } from "@/lib/lang";

export const Route = createFileRoute("/admin/inventory")({ component: InventoryPage });
type ProductStock = { id: string; name: string; slug: string | null; stock: number; low_stock_threshold: number; status: string };
type Movement = { id: string; product_id: string; change: number; reason: string; created_at: string };

function InventoryPage() {
  const { t } = useLang();
  const { user } = useAuth();
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<ProductStock | null>(null);
  const [mode, setMode] = useState<"adjust" | "threshold">("adjust");
  const [stockFilter, setStockFilter] = useState<"all" | "low" | "out">("all");
  const [changeValue, setChangeValue] = useState("");
  const [reasonValue, setReasonValue] = useState("");
  const [thresholdValue, setThresholdValue] = useState("5");
  const pageSize = 20;
  const products = useQuery({ queryKey: ["admin-inventory", page], staleTime: 15_000, queryFn: async () => {
    const { data, count, error } = await (supabase as any).from("products").select("id,name,slug,stock,low_stock_threshold,status", { count: "exact" }).order("name").range(page * pageSize, (page + 1) * pageSize - 1);
    if (error) throw new Error(error.message);
    return { rows: (data ?? []) as ProductStock[], count: count ?? 0 };
  }});
  const alerts = useQuery({ queryKey: ["admin-inventory-alerts"], staleTime: 20_000, queryFn: async () => {
    const { data, error } = await (supabase as any).from("products").select("id,name,stock,low_stock_threshold,status").order("stock").limit(1000);
    if (error) throw new Error(error.message);
    return ((data ?? []) as ProductStock[]).filter((row) => Number(row.stock) <= Number(row.low_stock_threshold ?? 5));
  }});
  const movements = useQuery({ queryKey: ["admin-inventory-movements"], staleTime: 20_000, queryFn: async () => {
    const { data, error } = await (supabase as any).from("inventory_movements").select("id,product_id,change,reason,created_at").order("created_at", { ascending: false }).range(0, 9);
    if (error) throw new Error(error.message);
    return (data ?? []) as Movement[];
  }});

  const openAdjustment = (product: ProductStock, amount = "") => {
    setSelected(product);
    setMode("adjust");
    setChangeValue(amount);
    setReasonValue("");
  };
  const openThreshold = (product: ProductStock) => {
    setSelected(product);
    setMode("threshold");
    setThresholdValue(String(product.low_stock_threshold ?? 5));
  };

  const save = async (values: Record<string, string>) => {
    if (!selected) return;
    try {
      if (mode === "threshold") {
        const parsed = z.object({ low_stock_threshold: z.coerce.number().int().min(0).max(1_000_000) }).parse(values);
        const { error } = await (supabase as any).from("products").update(parsed).eq("id", selected.id);
        if (error) throw new Error(error.message);
        toast.success(t("সতর্কসীমা আপডেট হয়েছে", "Alert threshold updated"));
      } else {
        const parsed = z.object({ change: z.coerce.number().int().min(-100_000).max(100_000).refine((value) => value !== 0), reason: z.string().trim().min(1).max(500) }).parse(values);
        // v9: স্টক সমন্বয় সবসময় আসল Supabase RPC দিয়ে — লোকাল শাখা তুলে দেওয়া হয়েছে।
        const { error } = await supabase.rpc("adjust_admin_inventory_stock", { _product_id: selected.id, _change: parsed.change, _reason: parsed.reason });
        if (error) throw new Error(error.message);
        toast.success(t("ইনভেন্টরি আপডেট হয়েছে", "Inventory adjusted"));
      }
      setSelected(null);
      await Promise.all([client.invalidateQueries({ queryKey: ["admin-inventory"] }), client.invalidateQueries({ queryKey: ["admin-inventory-alerts"] }), client.invalidateQueries({ queryKey: ["admin-inventory-movements"] })]);
    } catch (error) { toast.error(error instanceof z.ZodError ? error.issues[0]?.message ?? t("তথ্য যাচাই করুন", "Check the values") : error instanceof Error ? error.message : t("সংরক্ষণ করা যায়নি", "Could not save")); }
  };

  const rows = products.data?.rows ?? [];
  // Page-scoped filter: applies to the 20 rows loaded on this page.
  const filteredRows =
    stockFilter === "low"
      ? rows.filter((row) => Number(row.stock ?? 0) <= Number(row.low_stock_threshold ?? 5))
      : stockFilter === "out"
        ? rows.filter((row) => Number(row.stock ?? 0) <= 0)
        : rows;
  const columns = [
    { key: "name", label: t("প্রোডাক্ট", "Product"), render: (row: ProductStock) => <div><div className="font-semibold">{row.name}</div><div className="text-[10px] text-muted-foreground">{row.slug ?? row.id.slice(0, 8)}</div></div> },
    { key: "stock", label: t("স্টক", "Stock"), render: (row: ProductStock) => Number(row.stock ?? 0) <= 0 ? <span className="inline-flex items-center gap-1.5"><span className="font-semibold tabular-nums text-red-700 dark:text-red-300">0</span><ABadge tone="danger" dot>{t("স্টক শেষ", "Out of stock")}</ABadge></span> : <span className="font-semibold tabular-nums">{Number(row.stock ?? 0).toLocaleString()}</span> },
    { key: "low_stock_threshold", label: t("সতর্কসীমা", "Alert at"), render: (row: ProductStock) => <button type="button" onClick={() => openThreshold(row)} className="rounded-md px-2 py-1 text-xs font-semibold text-[#ED1C24] hover:bg-[#ED1C24]/10 dark:text-red-300">{Number(row.low_stock_threshold ?? 5)}</button> },
    { key: "status", label: t("অবস্থা", "Status"), render: (row: ProductStock) => Number(row.stock ?? 0) <= 0 ? <ABadge tone="danger" dot>{t("স্টক শেষ", "Out of stock")}</ABadge> : Number(row.stock) <= Number(row.low_stock_threshold ?? 5) ? <ABadge tone="warning" dot>{t("কম স্টক", "Low stock")}</ABadge> : <ABadge tone="success" dot>{t("স্টকে আছে", "In stock")}</ABadge> },
  ];

  return <>
    <PageHeader bn="ইনভেন্টরি" en="Inventory" description="স্টক সমন্বয়, সতর্কসীমা ও পরিবর্তনের ইতিহাস।" descriptionEn="Adjust stock, configure low-stock alerts and review movement history." />
    <GlassCard className="border-amber-500/40 bg-amber-500/[0.06]" bn="এখনই নজর দিন" en="Needs attention" actions={<ABadge tone="warning" dot>{alerts.data?.length ?? 0} {t("কম স্টক", "low stock")}</ABadge>}>
      {alerts.error && <p role="alert" className="text-sm text-destructive">{String(alerts.error.message)}</p>}
      {!alerts.error && !alerts.data?.length && <div className="flex items-center gap-3 rounded-xl bg-card px-4 py-3 text-sm text-muted-foreground"><PackageSearch className="h-4 w-4"/>{t("সব প্রোডাক্ট নির্ধারিত স্টকের ওপরে আছে।", "All products are above their alert thresholds.")}</div>}
      {!!alerts.data?.length && <>
        <div role="alert" className="mb-3 flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-[13px] font-medium text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(`${alerts.data.length}টি প্রোডাক্ট সতর্কসীমায় বা তার নিচে আছে — দ্রুত স্টক বাড়ান।`, `${alerts.data.length} products are at or below their alert threshold — restock soon.`)}</span>
        </div>
        <div className="flex flex-wrap gap-2">{alerts.data.slice(0, 8).map((row) => <ABadge key={row.id} tone="warning" dot><b>{row.name}</b><span className="tabular-nums">{row.stock} / {row.low_stock_threshold ?? 5}</span></ABadge>)}</div>
      </>}
    </GlassCard>
    <GlassCard bn="স্টক তালিকা" en="Stock levels" actions={<div className="flex flex-wrap items-center gap-2"><ASegmented value={stockFilter} onChange={setStockFilter} options={[
      { value: "all", label: t("সব", "All") },
      { value: "low", label: t("কম স্টক", "Low stock") },
      { value: "out", label: t("স্টক শেষ", "Out of stock") },
    ]} /><span className="flex items-center gap-1 text-xs text-muted-foreground"><Boxes className="h-4 w-4"/> {products.data?.count ?? 0} {t("প্রোডাক্ট", "products")}</span></div>}>
      {products.error && <p role="alert" className="mb-3 text-sm text-destructive">{String(products.error.message)}</p>}
      {products.isLoading ? <DataTable<ProductStock> columns={columns} rows={[]} rowKey={(row) => row.id} loading /> : <DataTable<ProductStock> columns={columns} rows={filteredRows} rowKey={(row) => row.id} menuFor={(product) => [
        { label: "স্টক যোগ +10 / Add stock +10", icon: <ArrowDownToLine className="h-3.5 w-3.5"/>, onClick: () => openAdjustment(product, "10") },
        { label: "স্টক কমান -1 / Remove stock -1", icon: <ArrowUpFromLine className="h-3.5 w-3.5"/>, danger: true, onClick: () => openAdjustment(product, "-1") },
        { label: "সমন্বয় / Custom adjustment", icon: <Boxes className="h-3.5 w-3.5"/>, onClick: () => openAdjustment(product) },
      ]} />}
      <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground"><span>{t("পৃষ্ঠা", "Page")} {page + 1} / {Math.max(1, Math.ceil((products.data?.count ?? 0) / pageSize))}</span><div className="flex gap-2"><AButton variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))} className="h-8 w-8 px-0"><ChevronLeft className="h-4 w-4"/></AButton><AButton variant="outline" size="sm" disabled={(page + 1) * pageSize >= (products.data?.count ?? 0)} onClick={() => setPage((value) => value + 1)} className="h-8 w-8 px-0"><ChevronRight className="h-4 w-4"/></AButton></div></div>
    </GlassCard>
    <GlassCard bn="সাম্প্রতিক স্টক পরিবর্তন" en="Recent stock movements">
      {movements.error && <p role="alert" className="text-sm text-destructive">{String(movements.error.message)}</p>}
      {movements.isLoading && <div className="h-20 animate-pulse rounded-xl bg-muted"/>}
      {!movements.isLoading && !movements.data?.length && <p className="py-5 text-center text-sm text-muted-foreground">{t("এখনো কোনো স্টক পরিবর্তন নেই", "No stock movements yet")}</p>}
      {(movements.data ?? []).map((movement) => <div key={movement.id} className="flex items-center gap-3 border-t border-border py-3 first:border-0"><span className={`grid h-8 w-8 place-items-center rounded-lg ${movement.change > 0 ? "bg-emerald-500/10 text-emerald-700" : "bg-red-500/10 text-red-700"}`}>{movement.change > 0 ? <ArrowDownToLine className="h-4 w-4"/> : <ArrowUpFromLine className="h-4 w-4"/>}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{rows.find((item) => item.id === movement.product_id)?.name ?? movement.product_id.slice(0, 8)}</span><span className="block truncate text-xs text-muted-foreground">{movement.reason}</span></span><span className={`font-semibold tabular-nums ${movement.change > 0 ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}`}>{movement.change > 0 ? "+" : ""}{movement.change}</span><time className="hidden text-xs text-muted-foreground md:block">{new Date(movement.created_at).toLocaleString()}</time></div>)}
    </GlassCard>
    <AModal
      open={!!selected}
      onClose={() => setSelected(null)}
      title={selected ? `${selected.name} · ${mode === "adjust" ? t("স্টক সমন্বয়", "Adjust stock") : t("সতর্কসীমা", "Alert threshold")}` : ""}
      description={mode === "adjust" ? t("স্টক যোগে ধনাত্মক, কমাতে ঋণাত্মক সংখ্যা দিন।", "Use a positive number to add and a negative number to remove.") : t("স্টক এই সংখ্যায় নামলে সতর্ক করা হবে।", "You will be alerted when stock falls to this number.")}
      footer={
        <>
          <AButton variant="ghost" onClick={() => setSelected(null)}>
            {t("বাতিল", "Cancel")}
          </AButton>
          <AButton
            onClick={() =>
              void save(
                mode === "adjust"
                  ? { change: changeValue, reason: reasonValue }
                  : { low_stock_threshold: thresholdValue },
              )
            }
          >
            {t("সেভ করুন", "Save")}
          </AButton>
        </>
      }
    >
      {mode === "adjust" ? (
        <div className="space-y-4">
          <AField label={t("স্টক পরিবর্তন (+/-)", "Stock change (+/-)")} required>
            <AInput
              type="number"
              value={changeValue}
              onChange={(e) => setChangeValue(e.target.value)}
              placeholder="+10"
            />
          </AField>
          <AField label={t("কারণ", "Reason")} required>
            <ATextarea
              rows={3}
              value={reasonValue}
              onChange={(e) => setReasonValue(e.target.value)}
            />
          </AField>
        </div>
      ) : (
        <AField label={t("কম-স্টক সতর্কসীমা", "Low-stock alert threshold")} required>
          <AInput
            type="number"
            min={0}
            value={thresholdValue}
            onChange={(e) => setThresholdValue(e.target.value)}
          />
        </AField>
      )}
    </AModal>
  </>;
}
