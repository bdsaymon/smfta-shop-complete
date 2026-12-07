import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { PageHeader, DataTable } from "@/components/dashboard/ui";
import {
  APanel,
  AModal,
  AConfirm,
  AButton,
  AInput,
  AField,
  ASwitch,
  ABadge,
} from "@/components/admin/controls";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { useLang } from "@/lib/lang";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/categories")({
  head: () => ({ meta: [{ title: "ক্যাটাগরি / Categories" }] }),
  component: CategoriesPage,
});

type C = { id?: string; name: string; slug: string; status: string };

function CategoriesPage() {
  const { t } = useLang();
  const [rows, setRows] = useState<C[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<C | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<C | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", slug: "", active: true });

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.from("categories").select("*").order("name");
    if (error) setErr(error.message);
    setRows((data ?? []) as any);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["categories"], load);

  const create = async (v: Record<string, string>) => {
    const slug =
      v.slug ||
      v.name
        .toLowerCase()
        .replace(/\s+/g, "-")
        .replace(/[^\w-]/g, "");
    const { error } = await supabase
      .from("categories")
      .insert({ name: v.name, slug, status: v.status || "active" });
    if (error) toast.error(error.message);
    else {
      toast.success("ক্যাটাগরি তৈরি হয়েছে।");
      load();
    }
  };
  const updateRow = async (id: string | undefined, v: Record<string, any>) => {
    // BUG-1: id না থাকলে আপডেট বন্ধ করো — নইলে লোকাল ক্লায়েন্টে
    // eq("id", undefined) সব id-হীন রো-কে মেলাত (এখন আর মেলায় না,
    // তবু এখানেই সৎ এরর দেখানো উচিত)।
    if (!id) {
      toast.error("এই ক্যাটাগরির id নেই — সম্পাদনা করা যাবে না।");
      return;
    }
    const { error } = await supabase
      .from("categories")
      .update({ name: v.name, slug: v.slug, status: v.status })
      .eq("id", id);
    if (error) toast.error(error.message);
    else {
      toast.success("ক্যাটাগরি আপডেট হয়েছে।");
      load();
    }
  };
  const del = async (id: string | undefined) => {
    // BUG-1: id না থাকলে মুছুন বন্ধ করো — এটাই ছিল "একটা মুছলে সব
    // মুছে যায়" বাগের মূল কারণ।
    if (!id) {
      toast.error("এই ক্যাটাগরির id নেই — মুছে ফেলা যাবে না।");
      return;
    }
    const { error } = await supabase.from("categories").delete().eq("id", id);
    if (error) toast.error(error.message);
    else {
      toast.success("ক্যাটাগরি মুছে ফেলা হয়েছে।");
      load();
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm({ name: "", slug: "", active: true });
    setDialogOpen(true);
  };
  const openEdit = (row: C) => {
    setEditing(row);
    setForm({ name: row.name, slug: row.slug, active: row.status === "active" });
    setDialogOpen(true);
  };
  const saveForm = async () => {
    const values = {
      name: form.name.trim(),
      slug: form.slug.trim(),
      status: form.active ? "active" : "inactive",
    };
    if (!values.name) return;
    setDialogOpen(false);
    if (editing) await updateRow(editing.id, values);
    else await create(values);
  };

  return (
    <>
      <PageHeader
        bn="ক্যাটাগরি"
        en="Categories"
        actions={
          <AButton variant="outline" size="sm" onClick={load} className="h-8 w-8 px-0">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </AButton>
        }
      />
      <APanel
        title={t("সমস্ত ক্যাটাগরি", "All Categories")}
        actions={
          <AButton onClick={openCreate} size="sm">
            <Plus className="h-3.5 w-3.5" /> {t("নতুন", "New")}
          </AButton>
        }
      >
        {err && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-[12px] text-red-700">
            {err}
          </div>
        )}
        <DataTable<C>
          // BUG-5: id-হীন সিড রো-তেও স্থিতিশীল key — id ?? slug ?? নাম।
          rowKey={(r) => r.id ?? r.slug ?? r.name}
          columns={[
            {
              key: "name",
              label: "নাম",
              render: (r) => <span className="font-semibold">{r.name}</span>,
            },
            {
              key: "slug",
              label: "স্লাগ",
              render: (r) => <span className="font-mono text-xs">{r.slug}</span>,
            },
            {
              key: "status",
              label: "স্ট্যাটাস",
              render: (r) =>
                r.status === "active" ? (
                  <ABadge tone="success" dot>
                    {t("সক্রিয়", "Active")}
                  </ABadge>
                ) : (
                  <ABadge tone="neutral" dot>
                    {t("নিষ্ক্রিয়", "Inactive")}
                  </ABadge>
                ),
            },
          ]}
          rows={rows}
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
      </APanel>

      <AModal
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? t("ক্যাটাগরি সম্পাদনা", "Edit Category") : t("নতুন ক্যাটাগরি", "New Category")}
        description={
          editing ? editing.name : t("নতুন ক্যাটাগরি যোগ করুন।", "Add a new category.")
        }
        footer={
          <>
            <AButton variant="ghost" onClick={() => setDialogOpen(false)}>
              {t("বাতিল", "Cancel")}
            </AButton>
            <AButton onClick={() => void saveForm()} disabled={!form.name.trim()}>
              {t("সেভ করুন", "Save")}
            </AButton>
          </>
        }
      >
        <div className="space-y-4">
          <AField label={t("নাম", "Name")} required>
            <AInput
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder={t("ক্যাটাগরির নাম", "Category name")}
            />
          </AField>
          <AField
            label={t("স্লাগ", "Slug")}
            hint={t("খালি রাখলে নাম থেকে তৈরি হবে।", "Left empty, it is generated from the name.")}
          >
            <AInput
              value={form.slug}
              onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
              placeholder="category-slug"
            />
          </AField>
          <ASwitch
            checked={form.active}
            onChange={(v) => setForm((f) => ({ ...f, active: v }))}
            label={t("সক্রিয়", "Active")}
            hint={t("বন্ধ থাকলে ক্যাটাগরিটি সাইটে দেখাবে না।", "When off, the category is hidden on the site.")}
          />
        </div>
      </AModal>

      <AConfirm
        open={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) void del(pendingDelete.id);
          setPendingDelete(null);
        }}
        title={t("ক্যাটাগরি মুছে ফেলবেন?", "Delete this category?")}
        message={pendingDelete?.name ?? ""}
        confirmLabel={t("মুছে ফেলুন", "Delete")}
        danger
      />
    </>
  );
}
