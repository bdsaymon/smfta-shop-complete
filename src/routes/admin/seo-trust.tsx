import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Save, RefreshCw } from "lucide-react";
import { PageHeader, GlassCard, FieldRow, TextInput, TextArea, InkButton } from "@/components/dashboard/ui";
import { supabase } from "@/integrations/supabase/client";
import { TRUST_KEYS, DEFAULT_TRUST } from "@/lib/trust.functions";

export const Route = createFileRoute("/admin/seo-trust")({
  head: () => ({ meta: [{ title: "SEO & Trust Management" }] }),
  component: SeoTrustPage,
});

const TEXTAREAS = new Set([
  "business_description",
  "business_description_ar",
  "delivery_note",
  "refund_note",
  "trust_statements",
  "partners",
  "faq",
]);

const LABELS: Record<string, string> = {
  business_description: "Business description (English)",
  business_description_ar: "Business description (Arabic)",
  support_email: "Support email",
  support_whatsapp: "Support WhatsApp",
  support_hours: "Support hours",
  company_address: "Business address",
  delivery_note: "Delivery policy note",
  refund_note: "Refund policy note",
  trust_statements: 'Trust statements — JSON array, e.g. ["Statement one","Statement two"]',
  partners:
    'Verified partners — JSON array of {"name","relationship","products","evidence","website","verified_at"}',
  faq: 'FAQ — JSON array of {"q","a"} (leave empty to use the built-in factual FAQ)',
};

const JSON_KEYS = new Set(["trust_statements", "partners", "faq"]);

function SeoTrustPage() {
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const load = async () => {
    setLoading(true);
    const { data } = await supabase.from("app_config").select("key,value").in("key", TRUST_KEYS);
    const m: Record<string, string> = {};
    for (const r of data ?? []) {
      const v = r.value && typeof r.value === "object" && "value" in r.value ? r.value.value : r.value;
      m[r.key] = typeof v === "string" ? v : v ? JSON.stringify(v, null, 2) : "";
    }
    setValues(m);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    setSaving(true);
    setMsg("");
    for (const key of JSON_KEYS) {
      const raw = (values[key] ?? "").trim();
      if (!raw) continue;
      try {
        JSON.parse(raw);
      } catch {
        setSaving(false);
        setMsg(`Invalid JSON in "${LABELS[key]}" — nothing was saved.`);
        return;
      }
    }
    const rows = TRUST_KEYS.map((key) => ({ key, value: { value: (values[key] ?? "").trim() } }));
    const { error } = await supabase.from("app_config").upsert(rows, { onConflict: "key" });
    setSaving(false);
    setMsg(error ? error.message : "Saved. Public pages update on next load.");
  };

  return (
    <div className="space-y-4">
      <PageHeader
        en="SEO & Trust Management"
        bn="SEO ও ট্রাস্ট ম্যানেজমেন্ট"
        description="Business facts used on About, Trust, Partners, FAQ, Delivery and Contact pages"
      />
      <GlassCard>
        {loading ? (
          <div className="p-4 text-sm text-muted-foreground">Loading…</div>
        ) : (
          <div className="space-y-3 p-1">
            {TRUST_KEYS.map((key) => (
              <FieldRow key={key} en={LABELS[key] ?? key} bn={LABELS[key] ?? key}>
                {TEXTAREAS.has(key) ? (
                  <TextArea
                    rows={key === "partners" || key === "faq" ? 8 : 4}
                    value={values[key] ?? ""}
                    placeholder={
                      JSON_KEYS.has(key)
                        ? JSON.stringify(DEFAULT_TRUST[key], null, 2).slice(0, 400)
                        : String(DEFAULT_TRUST[key] ?? "")
                    }
                    onChange={(e) => setValues((s) => ({ ...s, [key]: e.target.value }))}
                  />
                ) : (
                  <TextInput
                    value={values[key] ?? ""}
                    placeholder={String(DEFAULT_TRUST[key] ?? "")}
                    onChange={(e) => setValues((s) => ({ ...s, [key]: e.target.value }))}
                  />
                )}
              </FieldRow>
            ))}
            <div className="flex items-center gap-3 pt-2">
              <InkButton onClick={save} disabled={saving}>
                <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save"}
              </InkButton>
              <InkButton onClick={load}>
                <RefreshCw className="h-4 w-4" /> Reload
              </InkButton>
              {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
            </div>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
