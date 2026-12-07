import { toast } from "sonner";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  PageHeader,
  GlassCard,
  FieldRow,
  TextInput,
  TextArea,
  InkButton,
} from "@/components/dashboard/ui";
import { Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";

export const Route = createFileRoute("/admin/copyright")({
  head: () => ({ meta: [{ title: "কপিরাইট / Copyright" }] }),
  component: CopyrightPage,
});

function CopyrightPage() {
  const keys = [
    "copyright_company_name",
    "copyright_developer_name",
    "copyright_email",
    "copyright_website",
    "copyright_text",
  ];
  const [values, setValues] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const load = async () => {
    const { data } = await supabase.from("app_config").select("key,value").in("key", keys);
    const next: Record<string, any> = {};
    for (const r of data ?? [])
      next[r.key] =
        typeof r.value === "object" && r.value && "value" in r.value ? r.value.value : r.value;
    setValues(next);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["app_config"], load);
  const set = (k: string, v: any) => setValues((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from("app_config").upsert(
      keys.map((key) => ({ key, value: { value: values[key] ?? null }, is_public: true })),
      { onConflict: "key" },
    );
    setSaving(false);
    if (error) toast.error(error.message);
    else toast.success("Saved ✓");
  };
  return (
    <>
      <PageHeader
        bn="কপিরাইট ও ডেভেলপার তথ্য"
        en="Copyright & Developer Info"
        actions={
          <InkButton onClick={save}>
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "সেভ / Save"}
          </InkButton>
        }
      />

      <GlassCard bn="ডেভেলপার তথ্য" en="Developer Info Card">
        <FieldRow bn="কোম্পানির নাম" en="Company Name">
          <TextInput
            value={values.copyright_company_name || ""}
            onChange={(e) => set("copyright_company_name", e.target.value)}
          />
        </FieldRow>
        <FieldRow bn="ডেভেলপার নাম" en="Developer Name">
          <TextInput
            value={values.copyright_developer_name || ""}
            onChange={(e) => set("copyright_developer_name", e.target.value)}
          />
        </FieldRow>
        <FieldRow bn="ইমেইল" en="Email">
          <TextInput
            type="email"
            value={values.copyright_email || ""}
            onChange={(e) => set("copyright_email", e.target.value)}
          />
        </FieldRow>
        <FieldRow bn="ওয়েবসাইট" en="Website">
          <TextInput
            value={values.copyright_website || ""}
            onChange={(e) => set("copyright_website", e.target.value)}
          />
        </FieldRow>
        <FieldRow bn="কপিরাইট টেক্সট" en="Copyright Text">
          <TextArea
            rows={2}
            value={values.copyright_text || ""}
            onChange={(e) => set("copyright_text", e.target.value)}
          />
        </FieldRow>
      </GlassCard>

      <GlassCard bn="প্রিভিউ" en="Preview">
        <div className="glass-panel p-6 text-center">
          <div className="text-xs text-muted-foreground">এভাবে দেখাবে / Preview</div>
          <div className="mt-2 text-sm font-semibold">{values.copyright_text || "—"}</div>
          <div className="text-[11px] text-muted-foreground">
            Developed by {values.copyright_developer_name || "—"} · {values.copyright_email || "—"}
          </div>
        </div>
      </GlassCard>
    </>
  );
}
