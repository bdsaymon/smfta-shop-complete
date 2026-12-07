import { useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Download, FileJson, FileSpreadsheet, Upload } from "lucide-react";
import { z } from "zod";
import { toast } from "sonner";
import { GhostButton, GlassCard, PageHeader } from "@/components/dashboard/ui";
import { downloadCsv, downloadJson } from "@/components/dashboard/ui";
import { supabase } from "@/integrations/supabase/client";
import { useLang } from "@/lib/lang";

export const Route = createFileRoute("/admin/data-tools")({ component: DataToolsPage });
const EXPORTS = [
  { table: "orders", bn: "অর্ডার (গ্রাহক পরিচিতি ছাড়া)", en: "Orders (no customer identity)", columns: "id,product_name,product_slug,package_label,status,payment_status,payment_method,price,created_at" },
  { table: "products", bn: "প্রোডাক্ট ক্যাটালগ", en: "Product catalog", columns: "id,name,slug,category_key,status,price,stock,low_stock_threshold" },
  { table: "categories", bn: "ক্যাটাগরি", en: "Categories", columns: "id,name,slug,title,subtitle,status,sort_order,created_at" },
  { table: "coupons", bn: "কুপন", en: "Coupons", columns: "id,code,description,discount_type,discount_value,starts_at,expires_at,usage_limit,usage_count,is_active,created_at" },
  { table: "support_tickets", bn: "টিকিট মেটাডেটা (গ্রাহক পরিচয়/বার্তা ছাড়া)", en: "Ticket metadata (no identity or messages)", columns: "id,subject,status,priority,created_at,updated_at,last_reply_at" },
  { table: "content_pages", bn: "কন্টেন্ট", en: "Content", columns: "id,slug,title,summary,content_type,status,published_at,created_at,updated_at" },
  { table: "activity_log", bn: "অ্যাক্টিভিটি লগ (অতিরিক্ত মেটাডেটা ছাড়া)", en: "Activity log (without extended metadata)", columns: "id,action,entity,entity_id,created_at" },
];

function DataToolsPage() {
  const { t, lang } = useLang();
  const [dataset, setDataset] = useState("orders");
  const [importTable, setImportTable] = useState<"products" | "categories">("products");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = EXPORTS.find((item) => item.table === dataset) ?? EXPORTS[0];

  const exportData = async (format: "csv" | "json") => {
    setBusy(true);
    try {
      const { data, error } = await (supabase as any).from(selected.table).select(selected.columns).order("created_at", { ascending: false }).range(0, 999);
      if (error) throw new Error(error.message);
      const rows = data ?? [];
      if (!rows.length) { toast.info(t("এক্সপোর্ট করার মতো কোনো তথ্য নেই", "No records to export")); return; }
      const filename = `msfta-${selected.table}-${new Date().toISOString().slice(0, 10)}.${format}`;
      if (format === "csv") downloadCsv(rows, filename); else downloadJson(rows, filename);
      toast.success(`${rows.length} ${t("টি রেকর্ড এক্সপোর্ট হয়েছে", "records exported")}`);
    } catch (error) { toast.error(error instanceof Error ? error.message : t("এক্সপোর্ট ব্যর্থ হয়েছে", "Export failed")); }
    finally { setBusy(false); }
  };

  const importFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error(t("ফাইল ৫ MB-এর কম হতে হবে", "File must be under 5 MB"));
      const parsedJson = JSON.parse(await file.text());
      const rawRows = Array.isArray(parsedJson) ? parsedJson : parsedJson?.rows;
      if (!Array.isArray(rawRows) || rawRows.length === 0 || rawRows.length > 500) throw new Error(t("১ থেকে ৫০০টি রেকর্ডের JSON অ্যারে দিন", "Provide a JSON array containing 1–500 records"));
      const schema = importTable === "products"
        ? z.array(z.object({ name: z.string().trim().min(1).max(180), slug: z.string().trim().max(180).optional(), category_key: z.string().trim().max(100).optional(), price: z.coerce.number().finite().nonnegative().optional(), stock: z.coerce.number().int().nonnegative().optional(), status: z.enum(["active", "inactive"]).optional() }).strip()).max(500)
        : z.array(z.object({ name: z.string().trim().min(1).max(120), slug: z.string().trim().min(1).max(120), status: z.enum(["active", "inactive"]).optional(), sort_order: z.coerce.number().int().optional(), title: z.string().max(180).optional(), subtitle: z.string().max(300).optional() }).strip()).max(500);
      const validated = schema.parse(rawRows);
      const { error } = await (supabase as any).from(importTable).insert(validated);
      if (error) throw new Error(error.message);
      toast.success(`${validated.length} ${t("টি রেকর্ড ইমপোর্ট হয়েছে", "records imported")}`);
    } catch (error) { toast.error(error instanceof z.ZodError ? `${t("রেকর্ড", "Record")} ${String(error.issues[0]?.path[0] ?? "")}: ${error.issues[0]?.message}` : error instanceof Error ? error.message : t("ইমপোর্ট ব্যর্থ হয়েছে", "Import failed")); }
    finally { setBusy(false); if (inputRef.current) inputRef.current.value = ""; }
  };

  return <>
    <PageHeader bn="ডেটা ইমপোর্ট ও এক্সপোর্ট" en="Data Import & Export" description="নিয়ন্ত্রিত ডেটাসেট ব্যাকআপ নিন বা যাচাইকৃত রেকর্ড যোগ করুন।" descriptionEn="Export approved datasets or import validated records." />
    <GlassCard bn="ডেটা এক্সপোর্ট" en="Export data">
      <p className="mb-4 text-sm text-muted-foreground">{t("এক্সপোর্টে শুধু নির্দিষ্ট নিরাপদ ফিল্ড আসে। অর্ডার/টিকিটে গ্রাহকের পরিচয়, যোগাযোগের তথ্য ও কথোপকথনের বার্তা থাকে না। প্রতি অনুরোধে সর্বোচ্চ ১,০০০ রেকর্ড।", "Exports include only selected safe fields. Customer identity, contact details and ticket messages are excluded. Up to 1,000 rows per export.")}</p>
      <label className="block text-xs font-semibold text-muted-foreground">{t("ডেটাসেট", "Dataset")}<select value={dataset} onChange={(event) => setDataset(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground sm:max-w-lg">{EXPORTS.map((item) => <option key={item.table} value={item.table}>{lang === "bn" ? item.bn : item.en}</option>)}</select></label>
      <div className="mt-4 flex flex-wrap gap-2"><GhostButton disabled={busy} onClick={() => void exportData("csv")}><FileSpreadsheet className="h-4 w-4"/> CSV</GhostButton><GhostButton disabled={busy} onClick={() => void exportData("json")}><FileJson className="h-4 w-4"/> JSON</GhostButton><span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Download className="h-3.5 w-3.5"/>{t("লোকাল ডিভাইসে ডাউনলোড হবে", "Downloads to this device")}</span></div>
    </GlassCard>
    <GlassCard bn="JSON ইমপোর্ট" en="Import JSON">
      <p className="mb-4 text-sm text-muted-foreground">{t("শুধু প্রোডাক্ট ও ক্যাটাগরি যোগ করা যায়। বিদ্যমান রেকর্ড ও ব্যালান্স পরিবর্তন হয় না। প্রতিটি ফিল্ড স্কিমা দিয়ে যাচাই হয়।", "Only products and categories can be added. Existing records and balances are never changed. Every field is validated against a schema.")}</p>
      <label className="block text-xs font-semibold text-muted-foreground">{t("ইমপোর্টের লক্ষ্য", "Import target")}<select value={importTable} onChange={(event) => setImportTable(event.target.value as "products" | "categories")} className="mt-1.5 h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground sm:max-w-sm"><option value="products">{t("প্রোডাক্ট", "Products")}</option><option value="categories">{t("ক্যাটাগরি", "Categories")}</option></select></label>
      <input ref={inputRef} hidden type="file" accept="application/json,.json" onChange={(event) => void importFile(event.target.files?.[0])}/>
      <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Upload className="h-4 w-4"/>{busy ? t("প্রক্রিয়াকরণ…", "Processing…") : t("JSON ফাইল বাছুন", "Choose JSON file")}</button>
    </GlassCard>
  </>;
}
