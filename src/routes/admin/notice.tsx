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

export const Route = createFileRoute("/admin/notice")({
  head: () => ({ meta: [{ title: "নোটিশ / Notice" }] }),
  component: NoticePage,
});

type N = {
  id: string;
  title: string;
  body: string | null;
  priority: string;
  status: string;
  created_at: string;
};

const FIELDS: CrudField[] = [
  { key: "title", label: "Title", bn: "শিরোনাম", required: true },
  { key: "body", label: "Body", bn: "বিস্তারিত", type: "textarea" },
  {
    key: "priority",
    label: "Priority",
    bn: "অগ্রাধিকার",
    type: "select",
    options: ["high", "medium", "low"],
  },
  {
    key: "status",
    label: "Status",
    bn: "স্ট্যাটাস",
    type: "select",
    options: ["active", "inactive"],
  },
];

function NoticePage() {
  const [rows, setRows] = useState<N[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<N | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("notices")
      .select("*")
      .order("created_at", { ascending: false });
    setRows((data ?? []) as any);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["notices"], load);

  const create = async (v: Record<string, string>) => {
    const { error } = await supabase
      .from("notices")
      .insert({
        title: v.title,
        body: v.body || null,
        priority: v.priority || "medium",
        status: v.status || "active",
      });
    if (error) toast.error(error.message);
    else load();
  };
  const updateRow = async (id: string, v: Record<string, any>) => {
    const { error } = await supabase
      .from("notices")
      .update({ title: v.title, body: v.body || null, priority: v.priority, status: v.status })
      .eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };
  const confirmDel = async () => {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    setDeleteTargetId(null);
    const { error } = await supabase.from("notices").delete().eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };

  return (
    <>
      <PageHeader
        bn="নোটিশ"
        en="Notices"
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
        bn="সমস্ত নোটিশ"
        en="All Notices"
        actions={
          <Toolbar addLabel="নতুন" dialogTitle="নতুন নোটিশ" onCreate={create} fields={FIELDS} />
        }
      >
        <DataTable<N>
          rowKey={(r) => r.id}
          columns={[
            {
              key: "title",
              label: "শিরোনাম",
              render: (r) => <span className="font-semibold">{r.title}</span>,
            },
            { key: "priority", label: "অগ্রাধিকার", hideOnMobile: true },
            {
              key: "created_at",
              label: "তারিখ",
              hideOnMobile: true,
              render: (r) => new Date(r.created_at).toLocaleDateString(),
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
        title="নোটিশটি মুছে ফেলবেন?"
        message="এই নোটিশটি স্থায়ীভাবে মুছে ফেলা হবে।"
        confirmLabel="মুছে ফেলুন"
        danger
      />
    </>
  );
}
