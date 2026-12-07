import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { z } from "zod";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useLang } from "@/lib/lang";
import {
  DataTable,
  downloadCsv,
  GlassCard,
  PageHeader,
  toFieldValue,
} from "@/components/dashboard/ui";
import {
  AModal,
  AConfirm,
  AButton,
  AInput,
  ATextarea,
  AField,
  ASelect,
  ASwitch,
  ABadge,
} from "@/components/admin/controls";

export const Route = createFileRoute("/admin/coupons")({ component: CouponsPage });

type CouponRow = Record<string, unknown>;

const EMPTY_FORM: Record<string, string> = {
  code: "",
  description: "",
  discount_type: "percent",
  discount_value: "10",
  usage_limit: "",
  min_order_amount: "0",
  starts_at: "",
  expires_at: "",
  is_active: "true",
};

function CouponsPage() {
  const { t } = useLang();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CouponRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CouponRow | null>(null);
  const [form, setForm] = useState<Record<string, string>>(EMPTY_FORM);
  const pageSize = 20;

  const query = useQuery<{ rows: CouponRow[]; count: number }>({
    queryKey: ["admin-resource", "coupons", search, page],
    staleTime: 20_000,
    queryFn: async () => {
      let request = (supabase as any)
        .from("coupons")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (search.trim())
        request = request.ilike(
          "code",
          `%${search.trim().replaceAll("%", "\\%").replaceAll("_", "\\_")}%`,
        );
      const { data, error, count } = await request;
      if (error) throw new Error(error.message);
      return { rows: (data ?? []) as CouponRow[], count: count ?? 0 };
    },
  });

  const reload = () =>
    queryClient.invalidateQueries({ queryKey: ["admin-resource", "coupons"] });

  // Coupon validation / normalization — same rules as before.
  const normalize = (values: Record<string, string>) => {
    const shape: Record<string, z.ZodTypeAny> = {};
    const payload: Record<string, unknown> = {};
    const fieldTypes: Record<string, string> = {
      code: "text",
      description: "text",
      discount_type: "select",
      discount_value: "number",
      usage_limit: "number",
      min_order_amount: "number",
      starts_at: "text",
      expires_at: "text",
      is_active: "switch",
    };
    for (const [key, type] of Object.entries(fieldTypes)) {
      const value = values[key] ?? "";
      const required = key === "code" || key === "discount_type" || key === "discount_value";
      if (type === "number") {
        shape[key] = required
          ? z.coerce.number().finite().nonnegative()
          : z
              .union([z.literal(""), z.coerce.number().finite().nonnegative()])
              .transform((v) => (v === "" ? null : v));
        payload[key] = value === "" && !required ? null : Number(value);
      } else {
        shape[key] = required
          ? z.string().trim().min(1, t("এই ঘরটি আবশ্যক", "This field is required"))
          : z.string();
        payload[key] = key === "code" ? value.trim().toUpperCase() : value.trim();
      }
      if (key === "is_active") {
        shape[key] = z.enum(["true", "false"]);
        payload[key] = value === "true";
      }
    }
    const parsed = z.object(shape).safeParse(values);
    if (!parsed.success)
      throw new Error(
        parsed.error.issues[0]?.message ?? t("তথ্য যাচাই করুন", "Check the form values"),
      );
    for (const key of Object.keys(fieldTypes)) {
      const parsedValue = parsed.data[key];
      payload[key] =
        parsedValue === undefined
          ? payload[key]
          : key === "is_active"
            ? parsedValue === "true"
            : parsedValue;
    }
    if (user && !payload.created_by) payload.created_by = user.id;
    return payload;
  };

  const submit = async (values: Record<string, string>) => {
    try {
      const payload = normalize(values);
      if (editing) {
        const { error } = await (supabase as any)
          .from("coupons")
          .update(payload)
          .eq("id", editing.id);
        if (error) throw new Error(error.message);
        toast.success(t("পরিবর্তন সংরক্ষণ হয়েছে", "Changes saved"));
      } else {
        const result = await (supabase as any).from("coupons").insert(payload);
        if (result.error) throw new Error(result.error.message);
        toast.success(t("নতুন রেকর্ড তৈরি হয়েছে", "Record created"));
      }
      setDialogOpen(false);
      setEditing(null);
      await reload();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("সংরক্ষণ করা যায়নি", "Could not save"),
      );
    }
  };

  const remove = async (row: CouponRow) => {
    if (!row.id) return;
    const { error } = await (supabase as any).from("coupons").delete().eq("id", row.id);
    if (error) toast.error(error.message);
    else {
      toast.success(t("রেকর্ড মুছে ফেলা হয়েছে", "Record deleted"));
      await reload();
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };
  const openEdit = (row: CouponRow) => {
    setEditing(row);
    const next: Record<string, string> = { ...EMPTY_FORM };
    for (const key of Object.keys(EMPTY_FORM)) next[key] = toFieldValue(row[key]);
    // Stored booleans come back as true/false — the form keeps "true"/"false" strings.
    next.is_active = row.is_active === false ? "false" : "true";
    setForm(next);
    setDialogOpen(true);
  };
  const setField = (key: string, value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  const data = query.data?.rows ?? [];

  return (
    <>
      <PageHeader
        bn="কুপন ও ডিসকাউন্ট"
        en="Coupons & Discounts"
        description="সময়সীমা ও ব্যবহারসীমাসহ প্রোমো কোড তৈরি করুন।"
        descriptionEn="Create promo codes with date windows and redemption limits."
        actions={
          <>
            <AInput
              value={search}
              onChange={(event) => {
                setPage(0);
                setSearch(event.target.value);
              }}
              placeholder={t("কোড খুঁজুন…", "Search by code…")}
              className="w-44"
            />
            <AButton
              variant="outline"
              size="sm"
              onClick={() => {
                if (data.length) downloadCsv(data, "coupons.csv");
              }}
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t("CSV", "CSV")}</span>
            </AButton>
            <AButton onClick={openCreate} size="sm">
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t("নতুন যোগ করুন", "Add new")}</span>
              <span className="sm:hidden">{t("নতুন", "Add")}</span>
            </AButton>
          </>
        }
      />
      <GlassCard>
        {query.error && (
          <div
            role="alert"
            className="mb-3 flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm"
          >
            <div className="flex-1 text-muted-foreground">
              {String(query.error.message ?? query.error)}
              <button
                onClick={() => void query.refetch()}
                className="ml-2 font-semibold text-primary"
              >
                {t("আবার চেষ্টা করুন", "Try again")}
              </button>
            </div>
          </div>
        )}
        {query.isLoading && !query.data ? (
          <DataTable<CouponRow> columns={[]} rows={[]} loading rowKey={(row) => String(row.id ?? "")} />
        ) : (
          <DataTable<CouponRow>
            columns={[
              {
                key: "code",
                label: "কোড / Code",
                render: (row) => <span className="font-semibold">{String(row.code ?? "—")}</span>,
              },
              {
                key: "discount_type",
                label: "ধরন / Type",
                render: (row) =>
                  row.discount_type === "fixed"
                    ? t("নির্দিষ্ট পরিমাণ", "Fixed amount")
                    : t("শতাংশ", "Percentage"),
              },
              {
                key: "discount_value",
                label: "ছাড় / Discount",
                render: (row) => (
                  <span className="tabular-nums">
                    {row.discount_value == null
                      ? "—"
                      : `${Number(row.discount_value).toLocaleString()}${row.discount_type === "percent" ? "%" : ""}`}
                  </span>
                ),
              },
              {
                key: "usage_count",
                label: "ব্যবহৃত / Used",
                render: (row) => (
                  <span className="tabular-nums">
                    {row.usage_count == null ? "0" : Number(row.usage_count).toLocaleString()}
                  </span>
                ),
              },
              {
                key: "expires_at",
                label: "মেয়াদ / Expires",
                render: (row) =>
                  row.expires_at ? (
                    <span className="whitespace-nowrap text-xs text-muted-foreground">
                      {new Date(String(row.expires_at)).toLocaleDateString()}
                    </span>
                  ) : (
                    "—"
                  ),
              },
              {
                key: "is_active",
                label: "অবস্থা / Status",
                render: (row) =>
                  row.is_active === false ? (
                    <ABadge tone="neutral" dot>
                      {t("বন্ধ", "Paused")}
                    </ABadge>
                  ) : (
                    <ABadge tone="success" dot>
                      {t("সক্রিয়", "Active")}
                    </ABadge>
                  ),
              },
            ]}
            rows={data}
            rowKey={(row) => String(row.id ?? `${row.code ?? ""}`)}
            menuFor={(row) => [
              {
                label: "সম্পাদনা / Edit",
                icon: <Pencil className="h-3.5 w-3.5" />,
                onClick: () => openEdit(row),
              },
              {
                label: "মুছুন / Delete",
                icon: <Trash2 className="h-3.5 w-3.5" />,
                danger: true,
                onClick: () => setPendingDelete(row),
              },
            ]}
          />
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-xs text-muted-foreground">
          <span>
            {t("মোট", "Total")}: {(query.data?.count ?? 0).toLocaleString()}
          </span>
          <div className="flex items-center gap-2">
            <AButton
              variant="outline"
              size="sm"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="h-8 w-8 px-0"
            >
              <ChevronLeft className="h-4 w-4" />
            </AButton>
            <span>
              {page + 1} / {Math.max(1, Math.ceil((query.data?.count ?? 0) / pageSize))}
            </span>
            <AButton
              variant="outline"
              size="sm"
              disabled={(page + 1) * pageSize >= (query.data?.count ?? 0)}
              onClick={() => setPage((p) => p + 1)}
              className="h-8 w-8 px-0"
            >
              <ChevronRight className="h-4 w-4" />
            </AButton>
            <AButton
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              className="h-8 w-8 px-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </AButton>
          </div>
        </div>
      </GlassCard>

      <AModal
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? t("কুপন সম্পাদনা", "Edit Coupon") : t("নতুন কুপন", "New Coupon")}
        description={t(
          "সময়সীমা ও ব্যবহারসীমাসহ প্রোমো কোড তৈরি করুন।",
          "Create a promo code with a date window and redemption limit.",
        )}
        footer={
          <>
            <AButton variant="ghost" onClick={() => setDialogOpen(false)}>
              {t("বাতিল", "Cancel")}
            </AButton>
            <AButton onClick={() => void submit(form)} disabled={!form.code.trim()}>
              {t("সেভ করুন", "Save")}
            </AButton>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <AField label={t("কুপন কোড", "Coupon code")} required>
            <AInput
              value={form.code}
              onChange={(e) => setField("code", e.target.value.toUpperCase())}
              placeholder="SAVE10"
            />
          </AField>
          <AField label={t("ছাড়ের ধরন", "Discount type")} required>
            <ASelect
              value={form.discount_type}
              onChange={(v) => setField("discount_type", v)}
              options={[
                { value: "percent", label: t("শতাংশ", "Percentage") },
                { value: "fixed", label: t("নির্দিষ্ট পরিমাণ", "Fixed amount") },
              ]}
            />
          </AField>
          <AField label={t("ছাড়ের পরিমাণ", "Discount value")} required>
            <AInput
              type="number"
              min={0}
              value={form.discount_value}
              onChange={(e) => setField("discount_value", e.target.value)}
            />
          </AField>
          <AField label={t("ব্যবহারসীমা", "Usage limit")}>
            <AInput
              type="number"
              min={0}
              value={form.usage_limit}
              onChange={(e) => setField("usage_limit", e.target.value)}
            />
          </AField>
          <AField label={t("সর্বনিম্ন অর্ডার", "Minimum order")}>
            <AInput
              type="number"
              min={0}
              value={form.min_order_amount}
              onChange={(e) => setField("min_order_amount", e.target.value)}
            />
          </AField>
          <AField label={t("শুরু (ISO)", "Starts at (ISO)")}>
            <AInput
              value={form.starts_at}
              onChange={(e) => setField("starts_at", e.target.value)}
              placeholder="2026-01-01T00:00:00Z"
            />
          </AField>
          <AField label={t("মেয়াদ শেষ (ISO)", "Expires at (ISO)")}>
            <AInput
              value={form.expires_at}
              onChange={(e) => setField("expires_at", e.target.value)}
              placeholder="2026-12-31T23:59:59Z"
            />
          </AField>
          <div className="sm:col-span-2">
            <AField label={t("বর্ণনা", "Description")}>
              <ATextarea
                rows={3}
                value={form.description}
                onChange={(e) => setField("description", e.target.value)}
              />
            </AField>
          </div>
          <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 sm:col-span-2">
            <ASwitch
              checked={form.is_active === "true"}
              onChange={(v) => setField("is_active", v ? "true" : "false")}
              label={t("সক্রিয়", "Active")}
              hint={t("বন্ধ থাকলে কুপনটি ব্যবহার করা যাবে না।", "When off, the coupon cannot be redeemed.")}
            />
          </div>
        </div>
      </AModal>

      <AConfirm
        open={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) void remove(pendingDelete);
          setPendingDelete(null);
        }}
        title={t("কুপন মুছে ফেলবেন?", "Delete this coupon?")}
        message={String(pendingDelete?.code ?? "")}
        confirmLabel={t("মুছে ফেলুন", "Delete")}
        danger
      />
    </>
  );
}
