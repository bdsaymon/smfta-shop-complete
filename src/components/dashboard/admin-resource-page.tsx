import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft, ChevronRight, Download, Plus, RefreshCw } from "lucide-react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useLang } from "@/lib/lang";
import { DataTable, downloadCsv, GhostButton, GlassCard, InkButton, PageHeader, StatusPill, type CrudField } from "@/components/dashboard/ui";
import { CrudDialog } from "@/components/dashboard/ui";
import { toast } from "sonner";

export type AdminResourceConfig = {
  table: string;
  bn: string;
  en: string;
  descriptionBn?: string;
  descriptionEn?: string;
  searchKey?: string;
  orderBy?: string;
  pageSize?: number;
  readOnly?: boolean;
  fields: CrudField[];
  columns: { key: string; label: string; type?: "status" | "date" | "number" | "read" }[];
};

type ListResult = { rows: Record<string, unknown>[]; count: number };

export function AdminResourcePage({ config }: { config: AdminResourceConfig }) {
  const { t, pick } = useLang();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [dialog, setDialog] = useState(false);
  const pageSize = config.pageSize ?? 20;
  const key = ["admin-resource", config.table, search, page] as const;
  const query = useQuery<ListResult>({
    queryKey: key,
    staleTime: 20_000,
    queryFn: async () => {
      let request = (supabase as any).from(config.table).select("*", { count: "exact" }).order(config.orderBy ?? "created_at", { ascending: false }).range(page * pageSize, (page + 1) * pageSize - 1);
      if (search.trim() && config.searchKey) request = request.ilike(config.searchKey, `%${search.trim().replaceAll("%", "\\%").replaceAll("_", "\\_")}%`);
      const { data, error, count } = await request;
      if (error) throw new Error(error.message);
      return { rows: (data ?? []) as Record<string, unknown>[], count: count ?? 0 };
    },
  });

  const reload = () => queryClient.invalidateQueries({ queryKey: ["admin-resource", config.table] });
  const normalize = (values: Record<string, string>) => {
    const shape: Record<string, z.ZodTypeAny> = {};
    const payload: Record<string, unknown> = {};
    for (const field of config.fields) {
      const value = values[field.key] ?? "";
      if (field.type === "number") {
        shape[field.key] = field.required ? z.coerce.number().finite().nonnegative() : z.union([z.literal(""), z.coerce.number().finite().nonnegative()]).transform((v) => v === "" ? null : v);
        payload[field.key] = value === "" && !field.required ? null : Number(value);
      } else {
        shape[field.key] = field.required ? z.string().trim().min(1, t("এই ঘরটি আবশ্যক", "This field is required")) : z.string();
        payload[field.key] = config.table === "coupons" && field.key === "code" ? value.trim().toUpperCase() : value.trim();
      }
      if (config.table === "coupons" && field.key === "is_active") {
        shape[field.key] = z.enum(["true", "false"]);
        payload[field.key] = value === "true";
      }
    }
    const parsed = z.object(shape).safeParse(values);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? t("তথ্য যাচাই করুন", "Check the form values"));
    for (const field of config.fields) {
      const parsedValue = parsed.data[field.key];
      payload[field.key] = parsedValue === undefined ? payload[field.key] : (config.table === "coupons" && field.key === "is_active" ? parsedValue === "true" : parsedValue);
    }
    if (config.table === "content_pages" && payload.status === "published") payload.published_at = new Date().toISOString();
    if (user && !payload.created_by && config.table !== "support_tickets") payload.created_by = user.id;
    return payload;
  };

  const submit = async (values: Record<string, string>) => {
    try {
      const payload = normalize(values);
      const table = (supabase as any).from(config.table);
      const result = await table.insert(payload);
      if (result.error) throw new Error(result.error.message);
      toast.success(t("নতুন রেকর্ড তৈরি হয়েছে", "Record created"));
      setDialog(false);
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("সংরক্ষণ করা যায়নি", "Could not save"));
    }
  };

  const remove = async (row: Record<string, unknown>) => {
    if (!row.id) return;
    const { error } = await (supabase as any).from(config.table).delete().eq("id", row.id);
    if (error) toast.error(error.message);
    else { toast.success(t("রেকর্ড মুছে ফেলা হয়েছে", "Record deleted")); await reload(); }
  };

  const data = query.data?.rows ?? [];
  const columns = config.columns.map((column) => ({
    key: column.key,
    label: column.label,
    render: (row: Record<string, unknown>) => {
      const value = row[column.key];
      // BUG-9: boolean "পঠিত" কলামে active/inactive নয় — পঠিত/অপঠিত।
      if (column.type === "read") {
        const read = value === true || value === "true" || value === 1;
        return (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${
              read
                ? "bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300"
                : "bg-amber-500/10 text-amber-700 ring-amber-500/25 dark:text-amber-300"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {read ? t("পঠিত", "Read") : t("অপঠিত", "Unread")}
          </span>
        );
      }
      if (column.type === "status") return <StatusPill status={typeof value === "boolean" ? (value ? "active" : "inactive") : String(value ?? "—")} />;
      if (column.type === "date" && value) return <span className="whitespace-nowrap text-xs text-muted-foreground">{new Date(String(value)).toLocaleDateString()}</span>;
      if (column.type === "number" && value != null) return <span className="tabular-nums">{Number(value).toLocaleString()}</span>;
      return <span className="line-clamp-2">{value == null || value === "" ? "—" : String(value)}</span>;
    },
  }));

  return <>
    <PageHeader bn={config.bn} en={config.en} description={config.descriptionBn} descriptionEn={config.descriptionEn} actions={<>
      <div className="hidden h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 md:flex"><span className="text-xs text-muted-foreground">{t("খুঁজুন", "Search")}</span><input value={search} onChange={(event) => { setPage(0); setSearch(event.target.value); }} placeholder={pick("কোড বা শিরোনাম / Search records")} className="w-44 bg-transparent text-xs outline-none" /></div>
      <GhostButton onClick={() => { if (data.length) downloadCsv(data, `${config.table}.csv`); }}><Download className="h-3.5 w-3.5"/><span className="hidden sm:inline">{t("CSV", "CSV")}</span></GhostButton>
      {!config.readOnly && <InkButton onClick={() => setDialog(true)}><Plus className="h-3.5 w-3.5"/><span className="hidden sm:inline">{t("নতুন যোগ করুন", "Add new")}</span><span className="sm:hidden">{t("নতুন", "Add")}</span></InkButton>}
    </>} />
    <GlassCard>
      {query.error && <div role="alert" className="mb-3 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive"/><div className="flex-1 text-muted-foreground">{String(query.error.message ?? query.error)}<button onClick={() => void query.refetch()} className="ml-2 font-semibold text-primary">{t("আবার চেষ্টা করুন", "Try again")}</button></div></div>}
      {query.isLoading && !query.data ? <DataTable columns={columns} rows={[]} loading rowKey={(row) => String(row.id ?? "")} /> : <DataTable<Record<string, unknown>> columns={columns} rows={data} rowKey={(row) => String(row.id ?? `${row.client_id ?? row.code ?? row.slug ?? row.title}`)} onDelete={config.readOnly ? undefined : remove} editFields={config.readOnly ? undefined : config.fields} onEdit={config.readOnly ? undefined : (row, values) => { void (async () => { try { const payload = normalize(values); const { error } = await (supabase as any).from(config.table).update(payload).eq("id", row.id); if (error) throw new Error(error.message); toast.success(t("পরিবর্তন সংরক্ষণ হয়েছে", "Changes saved")); await reload(); } catch (error) { toast.error(error instanceof Error ? error.message : t("সংরক্ষণ করা যায়নি", "Could not save")); } })(); }} />}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-xs text-muted-foreground">
        <span>{t("মোট", "Total")}: {(query.data?.count ?? 0).toLocaleString()}</span>
        <div className="flex items-center gap-2"><button type="button" aria-label={t("আগের পৃষ্ঠা", "Previous page")} disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))} className="grid h-8 w-8 place-items-center rounded-lg border border-border disabled:opacity-40"><ChevronLeft className="h-4 w-4"/></button><span>{page + 1} / {Math.max(1, Math.ceil((query.data?.count ?? 0) / pageSize))}</span><button type="button" aria-label={t("পরের পৃষ্ঠা", "Next page")} disabled={(page + 1) * pageSize >= (query.data?.count ?? 0)} onClick={() => setPage((p) => p + 1)} className="grid h-8 w-8 place-items-center rounded-lg border border-border disabled:opacity-40"><ChevronRight className="h-4 w-4"/></button><button type="button" onClick={() => void query.refetch()} aria-label={t("রিফ্রেশ", "Refresh")} className="grid h-8 w-8 place-items-center rounded-lg border border-border"><RefreshCw className="h-3.5 w-3.5"/></button></div>
      </div>
    </GlassCard>
    {dialog && <CrudDialog key={`${config.table}-new`} title={`${t(config.bn, config.en)} · ${t("নতুন", "New")}`} fields={config.fields} draftKey={`${config.table}-new`} onClose={() => setDialog(false)} onSubmit={(values) => { void submit(values); }} />}
  </>;
}
