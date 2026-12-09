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
  type CrudField,
} from "@/components/dashboard/ui";
import { supabase } from "@/lib/db";
import { AConfirm } from "@/components/admin/controls";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";

export const Route = createFileRoute("/admin/social")({
  head: () => ({ meta: [{ title: "সোশ্যাল মিডিয়া / Social Media" }] }),
  component: SocialPage,
});

type S = {
  id: string;
  group_name: string;
  platform: string;
  url: string;
  icon: string | null;
  status: string;
};

const fields: CrudField[] = [
  { key: "platform", label: "Platform", bn: "প্ল্যাটফর্ম", required: true },
  { key: "url", label: "URL", bn: "লিঙ্ক", required: true, placeholder: "https://..." },
  { key: "icon", label: "Icon class", bn: "আইকন ক্লাস", placeholder: "fa-facebook" },
  {
    key: "status",
    label: "Status",
    bn: "স্ট্যাটাস",
    type: "select",
    options: ["active", "inactive"],
  },
];

function SocialPage() {
  const [rows, setRows] = useState<S[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("social_links")
      .select("*")
      .order("group_name")
      .order("sort_order")
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    else setRows((data ?? []) as any);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["social_links"], load);

  const create = (group_name: string) => async (v: Record<string, string>) => {
    const { error } = await supabase
      .from("social_links")
      .insert({
        group_name,
        platform: v.platform,
        url: v.url,
        icon: v.icon || "fa-link",
        status: v.status || "active",
      });
    if (error) toast.error(error.message);
    else load();
  };
  const updateRow = async (id: string, v: Record<string, any>) => {
    const { error } = await supabase
      .from("social_links")
      .update({
        platform: v.platform,
        url: v.url,
        icon: v.icon || "fa-link",
        status: v.status || "active",
      })
      .eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };
  const confirmDel = async () => {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    setDeleteTargetId(null);
    const { error } = await supabase.from("social_links").delete().eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };
  const primary = rows.filter((r) => r.group_name === "primary");
  const custom = rows.filter((r) => r.group_name !== "primary");

  const cols = [
    {
      key: "platform" as const,
      label: "প্ল্যাটফর্ম / Platform",
      render: (r: S) => <span className="font-semibold">{r.platform}</span>,
    },
    {
      key: "url" as const,
      label: "লিঙ্ক / URL",
      render: (r: S) => <span className="font-mono text-xs text-muted-foreground">{r.url}</span>,
    },
    {
      key: "icon" as const,
      label: "আইকন / Icon",
      hideOnMobile: true,
      render: (r: S) => <span className="font-mono text-xs">{r.icon}</span>,
    },
    {
      key: "status" as const,
      label: "স্ট্যাটাস / Status",
      render: (r: S) => <StatusPill status={r.status} />,
    },
  ];
  return (
    <>
      <PageHeader
        bn="সোশ্যাল মিডিয়া"
        en="Social Media"
        description="প্রধান ও কাস্টম সোশ্যাল লিঙ্ক।"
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
        bn="প্রধান লিঙ্ক"
        en="Primary Links"
        actions={
          <Toolbar
            addLabel="নতুন লিঙ্ক"
            dialogTitle="নতুন প্রধান লিঙ্ক"
            onCreate={create("primary")}
            fields={fields}
          />
        }
      >
        <DataTable<S>
          rowKey={(r) => r.id}
          columns={cols}
          rows={primary}
          crud={{
            remove: (pred) => {
              const r = primary.find(pred);
              if (r) setDeleteTargetId(r.id);
            },
            update: (pred, patch) => {
              const r = primary.find(pred);
              if (r) updateRow(r.id, patch as any);
            },
            editFields: fields,
          }}
        />
      </GlassCard>
      <GlassCard
        bn="কাস্টম সোশ্যাল লিঙ্ক"
        en="Custom Social Links"
        actions={
          <Toolbar
            addLabel="কাস্টম যুক্ত করুন"
            dialogTitle="নতুন কাস্টম লিঙ্ক"
            onCreate={create("custom")}
            fields={fields}
          />
        }
      >
        <DataTable<S>
          rowKey={(r) => r.id}
          columns={cols}
          rows={custom}
          crud={{
            remove: (pred) => {
              const r = custom.find(pred);
              if (r) setDeleteTargetId(r.id);
            },
            update: (pred, patch) => {
              const r = custom.find(pred);
              if (r) updateRow(r.id, patch as any);
            },
            editFields: fields,
          }}
        />
      </GlassCard>
      <AConfirm
        open={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => void confirmDel()}
        title="Delete social link?"
        message="This social media link will be permanently removed."
        confirmLabel="Delete link"
        danger
      />
    </>
  );
}
