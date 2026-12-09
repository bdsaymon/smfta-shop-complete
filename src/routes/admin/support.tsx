import { toast } from "sonner";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { RefreshCw, Save } from "lucide-react";
import {
  Toolbar,
  DataTable,
  StatusPill,
  type CrudField,
} from "@/components/dashboard/ui";
import {
  AButton,
  AConfirm,
  APageHeader,
  APanel,
  ASwitch,
} from "@/components/admin/controls";
import { supabase } from "@/lib/db";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";

export const Route = createFileRoute("/admin/support")({
  head: () => ({ meta: [{ title: "সাপোর্ট লিঙ্ক / Support Links" }] }),
  component: SupportPage,
});

type S = { id: string; label: string; type: string; url: string; status: string };

const VIS_KEYS = ["support_show_whatsapp", "support_show_telegram", "support_show_channels"];

const FIELDS: CrudField[] = [
  { key: "label", label: "Label", bn: "লেবেল", required: true },
  {
    key: "type",
    label: "Type",
    bn: "টাইপ",
    type: "select",
    options: ["Messenger", "WhatsApp", "Telegram", "Email", "Phone", "Other"],
  },
  { key: "url", label: "URL", bn: "লিঙ্ক", required: true, placeholder: "https://..." },
  {
    key: "status",
    label: "Status",
    bn: "স্ট্যাটাস",
    type: "select",
    options: ["active", "inactive"],
  },
];

function SupportPage() {
  const [rows, setRows] = useState<S[]>([]);
  const [loading, setLoading] = useState(true);
  const [vis, setVis] = useState<Record<string, boolean>>({
    support_show_whatsapp: true,
    support_show_telegram: true,
    support_show_channels: true,
  });
  const [savingVis, setSavingVis] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const loadVisibility = async () => {
    const { data } = await supabase
      .from("app_config")
      .select("key,value")
      .in("key", VIS_KEYS);
    const next: Record<string, boolean> = {
      support_show_whatsapp: true,
      support_show_telegram: true,
      support_show_channels: true,
    };
    for (const r of data ?? []) {
      const v: any = (r as any).value;
      const raw = v && typeof v === "object" && "value" in v ? v.value : v;
      const s = String(raw ?? "").trim().toLowerCase();
      if (s !== "") next[(r as any).key] = !(s === "false" || s === "0" || s === "off" || s === "no");
    }
    setVis(next);
  };

  const saveVisibility = async () => {
    setSavingVis(true);
    const { error } = await supabase.from("app_config").upsert(
      VIS_KEYS.map((k) => ({
        key: k,
        value: { value: vis[k] ? "true" : "false" },
        is_public: true,
      })),
      { onConflict: "key" },
    );
    setSavingVis(false);
    if (error) toast.error(error.message);
    else toast.success("Saved ✓");
  };

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("support_links")
      .select("*")
      .order("sort_order")
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    else setRows((data ?? []) as any);
    setLoading(false);
    loadVisibility();
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["support_links"], load);
  useAdminRealtime(["app_config"], loadVisibility);

  const create = async (v: Record<string, string>) => {
    const { error } = await supabase
      .from("support_links")
      .insert({
        label: v.label,
        type: v.type || "Other",
        url: v.url,
        status: v.status || "active",
      });
    if (error) toast.error(error.message);
    else load();
  };
  const updateRow = async (id: string, v: Record<string, any>) => {
    const { error } = await supabase
      .from("support_links")
      .update({ label: v.label, type: v.type, url: v.url, status: v.status })
      .eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };
  const confirmDel = async () => {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    setDeleteTargetId(null);
    const { error } = await supabase.from("support_links").delete().eq("id", id);
    if (error) toast.error(error.message);
    else load();
  };
  return (
    <>
      <APageHeader
        crumbs={[{ label: "Admin" }, { label: "Support Links" }]}
        title="Support Links"
        description="গ্রাহক যোগাযোগের সকল মাধ্যম।"
        actions={
          <AButton variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </AButton>
        }
      />
      <APanel
        title="Public visibility"
        subtitle="Which contact channels customers see on the support page"
        actions={
          <AButton onClick={() => void saveVisibility()} disabled={savingVis}>
            <Save className="h-3.5 w-3.5" /> {savingVis ? "Saving…" : "Save"}
          </AButton>
        }
      >
        <div className="space-y-5">
          <ASwitch
            checked={vis.support_show_whatsapp}
            onChange={(v) => setVis((s) => ({ ...s, support_show_whatsapp: v }))}
            label="WhatsApp helpline"
            hint="Show the WhatsApp contact option on the public support page."
          />
          <ASwitch
            checked={vis.support_show_telegram}
            onChange={(v) => setVis((s) => ({ ...s, support_show_telegram: v }))}
            label="Telegram helpline"
            hint="Show the Telegram contact option on the public support page."
          />
          <ASwitch
            checked={vis.support_show_channels}
            onChange={(v) => setVis((s) => ({ ...s, support_show_channels: v }))}
            label="Other contact channels"
            hint="Show the list of other contact channels below."
          />
        </div>
      </APanel>
      <APanel
        title="All links"
        actions={
          <Toolbar
            addLabel="নতুন লিঙ্ক"
            dialogTitle="নতুন সাপোর্ট লিঙ্ক"
            onCreate={create}
            fields={FIELDS}
          />
        }
      >
        <DataTable<S>
          rowKey={(r) => r.id}
          columns={[
            {
              key: "label",
              label: "লেবেল / Label",
              render: (r) => <span className="font-semibold">{r.label}</span>,
            },
            { key: "type", label: "টাইপ / Type", hideOnMobile: true },
            {
              key: "url",
              label: "লিঙ্ক / URL",
              render: (r) => (
                <span className="font-mono text-xs text-muted-foreground">{r.url}</span>
              ),
            },
            {
              key: "status",
              label: "স্ট্যাটাস / Status",
              render: (r) => <StatusPill status={r.status} />,
            },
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
      </APanel>
      <AConfirm
        open={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => void confirmDel()}
        title="Delete support link?"
        message="This support contact channel will be permanently removed."
        confirmLabel="Delete"
        danger
      />
    </>
  );
}
