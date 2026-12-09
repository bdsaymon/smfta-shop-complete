import { toast } from "sonner";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  PageHeader,
  GlassCard,
  Toolbar,
  DataTable,
  StatusPill,
  CrudDialog,
  type CrudField,
} from "@/components/dashboard/ui";
import { supabase } from "@/lib/db";
import { AConfirm } from "@/components/admin/controls";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";

export const Route = createFileRoute("/admin/sliders")({
  head: () => ({ meta: [{ title: "স্লাইডার / Sliders" }] }),
  component: SlidersPage,
});

type S = {
  id: string;
  title: string;
  image_url: string | null;
  link: string;
  sort_order: number;
  status: string;
};

const FIELDS: CrudField[] = [
  { key: "title", label: "Title", bn: "শিরোনাম", required: true },
  { key: "image_url", label: "Image URL", bn: "ছবির URL" },
  { key: "link", label: "Link", bn: "লিঙ্ক" },
  { key: "sort_order", label: "Order", bn: "ক্রম", type: "number" },
  {
    key: "status",
    label: "Status",
    bn: "স্ট্যাটাস",
    type: "select",
    options: ["active", "inactive"],
  },
];

function SlidersPage() {
  const [rows, setRows] = useState<S[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<S | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase.from("sliders").select("*").order("sort_order");
    setRows((data ?? []) as any);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["sliders"], load);

  const create = async (v: Record<string, string>) => {
    const { error } = await supabase.from("sliders").insert({
      title: v.title,
      image_url: v.image_url || null,
      link: v.link || "#",
      sort_order: Number(v.sort_order) || 0,
      status: v.status || "active",
    });
    if (error) toast.error(error.message);
    else load();
  };
  const updateRow = async (id: string, v: Record<string, any>) => {
    const { error } = await supabase
      .from("sliders")
      .update({
        title: v.title,
        image_url: v.image_url || null,
        link: v.link || "#",
        sort_order: Number(v.sort_order) || 0,
        status: v.status,
      })
      .eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };
  const confirmDel = async () => {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    setDeleteTargetId(null);
    const { error } = await supabase.from("sliders").delete().eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };

  return (
    <>
      <PageHeader
        bn="হোম স্লাইডার"
        en="Home Sliders"
        actions={
          <button
            onClick={load}
            className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      />
      <GlassCard
        bn="সমস্ত স্লাইডার"
        en="All Sliders"
        actions={
          <Toolbar addLabel="নতুন" dialogTitle="নতুন স্লাইডার" onCreate={create} fields={FIELDS} />
        }
      >
        <DataTable<S>
          rowKey={(r) => r.id}
          columns={[
            {
              key: "sort_order",
              label: "#",
              render: (r) => <span className="font-mono text-xs">{r.sort_order}</span>,
            },
            {
              key: "title",
              label: "শিরোনাম",
              render: (r) => <span className="font-semibold">{r.title}</span>,
            },
            {
              key: "link",
              label: "লিঙ্ক",
              hideOnMobile: true,
              render: (r) => <span className="font-mono text-xs">{r.link}</span>,
            },
            { key: "status", label: "স্ট্যাটাস", render: (r) => <StatusPill status={r.status} /> },
          ]}
          rows={rows}
          crud={{
            remove: (pred) => {
              const r = rows.find(pred);
              if (r) setDeleteTargetId(r.id);
            },
            update: (pred, patch) => {
              const r = rows.find(pred);
              if (r) updateRow(r.id, patch as any);
            },
            editFields: FIELDS,
          }}
        />
      </GlassCard>
      <AConfirm
        open={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => void confirmDel()}
        title="স্লাইডারটি মুছে ফেলবেন?"
        message="হোম পেজ থেকে এই স্লাইডারটি সরিয়ে দেওয়া হবে।"
        confirmLabel="মুছে ফেলুন"
        danger
      />
    </>
  );
}
