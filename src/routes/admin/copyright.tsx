import { toast } from "sonner";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  PageHeader,
  GlassCard,
  FieldRow,
  TextInput,
  TextArea,
  InkButton,
} from "@/components/dashboard/ui";
import { ABadge, AButton, ASwitch } from "@/components/admin/controls";
import { Save, ShieldCheck, Lock, RotateCcw, Loader2, EyeOff } from "lucide-react";
import { supabase } from "@/lib/db";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import {
  getCopyrightInternalInstruction,
  resetCopyrightInternalInstruction,
  saveCopyrightInternalInstruction,
} from "@/lib/copyright-ai.functions";

export const Route = createFileRoute("/admin/copyright")({
  head: () => ({ meta: [{ title: "কপিরাইট / Copyright · SMFTA SHOP" }] }),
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

  // Confidential Server-Only Internal AI Copyright Instruction state (never stored in public app_config)
  const getInternalFn = useServerFn(getCopyrightInternalInstruction);
  const saveInternalFn = useServerFn(saveCopyrightInternalInstruction);
  const resetInternalFn = useServerFn(resetCopyrightInternalInstruction);
  const [internalLoading, setInternalLoading] = useState(true);
  const [internalSaving, setInternalSaving] = useState(false);
  const [internalResetting, setInternalResetting] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [brandNamesText, setBrandNamesText] = useState("SMFTA SHOP");
  const [domainsText, setDomainsText] = useState("");
  const [internalInstruction, setInternalInstruction] = useState("");
  const [internalUpdatedAt, setInternalUpdatedAt] = useState<string | null>(null);
  const [internalUpdatedBy, setInternalUpdatedBy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("app_config").select("key,value").in("key", keys);
    const next: Record<string, any> = {};
    for (const r of data ?? [])
      next[r.key] =
        typeof r.value === "object" && r.value && "value" in r.value ? r.value.value : r.value;
    setValues(next);
  }, []);

  const loadInternal = useCallback(async () => {
    setInternalLoading(true);
    try {
      const cfg = await getInternalFn();
      setAiEnabled(Boolean(cfg.enabled));
      setBrandNamesText((cfg.protectedBrandNames ?? ["SMFTA SHOP"]).join(", "));
      setDomainsText((cfg.protectedDomains ?? []).join(", "));
      setInternalInstruction(cfg.instruction ?? "");
      setInternalUpdatedAt(cfg.updatedAt ?? null);
      setInternalUpdatedBy(cfg.updatedBy ?? null);
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to load internal AI protection instruction");
    } finally {
      setInternalLoading(false);
    }
  }, [getInternalFn]);

  useEffect(() => {
    void load();
    void loadInternal();
  }, [load, loadInternal]);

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
    else toast.success("Public copyright info saved ✓");
  };

  const saveInternal = async () => {
    const brands = brandNamesText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const domains = domainsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!brands.length) {
      toast.error("কমপক্ষে একটি Protected Brand Name দিতে হবে।");
      return;
    }
    if (internalInstruction.trim().length < 20) {
      toast.error("Internal AI Instruction কমপক্ষে ২০ অক্ষরের হতে হবে।");
      return;
    }
    setInternalSaving(true);
    try {
      const saved = await saveInternalFn({
        data: {
          enabled: aiEnabled,
          protectedBrandNames: brands,
          protectedDomains: domains,
          instruction: internalInstruction.trim(),
        },
      });
      setInternalUpdatedAt(saved.updatedAt);
      setInternalUpdatedBy(saved.updatedBy);
      toast.success("Confidential Internal AI Copyright Instruction saved (server-only) ✓");
    } catch (e: any) {
      toast.error(e?.message ?? "Save failed");
    } finally {
      setInternalSaving(false);
    }
  };

  const resetInternal = async () => {
    setInternalResetting(true);
    try {
      const cfg = await resetInternalFn();
      setAiEnabled(cfg.enabled);
      setBrandNamesText(cfg.protectedBrandNames.join(", "));
      setDomainsText(cfg.protectedDomains.join(", "));
      setInternalInstruction(cfg.instruction);
      setInternalUpdatedAt(cfg.updatedAt);
      setInternalUpdatedBy(cfg.updatedBy);
      toast.success("Reset to default SMFTA SHOP AI Copyright Protection directive ✓");
    } catch (e: any) {
      toast.error(e?.message ?? "Reset failed");
    } finally {
      setInternalResetting(false);
    }
  };

  return (
    <>
      <PageHeader
        bn="কপিরাইট, আইপি সুরক্ষা ও গোপন AI নির্দেশনা"
        en="Copyright, IP Protection & Confidential AI Instruction"
        actions={
          <InkButton onClick={save}>
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "সেভ / Save Public Info"}
          </InkButton>
        }
      />

      <GlassCard bn="পাবলিক কপিরাইট ও ডেভেলপার তথ্য" en="Public Copyright & Developer Info">
        <FieldRow bn="কোম্পানির নাম" en="Company Name">
          <TextInput
            value={values.copyright_company_name || ""}
            onChange={(e) => set("copyright_company_name", e.target.value)}
            placeholder="SMFTA SHOP"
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
            placeholder="© 2026 SMFTA SHOP. All rights reserved."
          />
        </FieldRow>
      </GlassCard>

      <GlassCard
        bn="গোপন Internal AI Copyright Protection নির্দেশনা"
        en="Confidential Internal AI Instruction (Admin Only)"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-500/30 bg-violet-500/5 p-3.5 text-xs">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                <span>Strict Server-Side Privacy Enforced</span>
                <ABadge tone="violet">
                  <EyeOff className="h-3 w-3" /> Hidden from Public HTML, JS &amp; Public APIs
                </ABadge>
              </div>
              <p className="text-muted-foreground">
                এই নির্দেশনাটি শুধুমাত্র সার্ভার-সাইড AI System Prompt-এ যুক্ত হয় এবং শুধুমাত্র
                অনুমোদিত Admin এটি দেখতে বা পরিবর্তন করতে পারেন। সাধারণ ভিজিটর, পাবলিক পেজ, HTML
                সোর্স বা <code>/api/db</code> রেসপন্সে এটি কখনো প্রকাশিত হয় না।
              </p>
            </div>
          </div>
        </div>

        {internalLoading ? (
          <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading confidential AI configuration…
          </div>
        ) : (
          <div className="space-y-4">
            <ASwitch
              checked={aiEnabled}
              onChange={setAiEnabled}
              label="AI Copyright Protection Guard সক্রিয় রাখুন / Enable AI Copyright Guard"
              hint="সক্রিয় থাকলে Website AI ও Admin AI উভয়ের সার্ভার-সাইড System Prompt-এ গোপন সুরক্ষা নির্দেশনা কার্যকর থাকবে।"
            />

            <FieldRow
              bn="সুরক্ষিত ব্র্যান্ড নাম (কমা দিয়ে)"
              en="Protected Brand Names (comma-separated)"
            >
              <TextInput
                value={brandNamesText}
                onChange={(e) => setBrandNamesText(e.target.value)}
                placeholder="SMFTA SHOP, smftashop"
              />
            </FieldRow>

            <FieldRow
              bn="সুরক্ষিত ডোমেইন / URL (কমা দিয়ে)"
              en="Protected Domains / URLs (comma-separated)"
            >
              <TextInput
                value={domainsText}
                onChange={(e) => setDomainsText(e.target.value)}
                placeholder="smftashop.com, www.smftashop.com"
              />
            </FieldRow>

            <FieldRow
              bn="গোপন Internal AI নির্দেশনা"
              en="Confidential Internal AI Copyright Protection Instruction"
            >
              <TextArea
                rows={10}
                value={internalInstruction}
                onChange={(e) => setInternalInstruction(e.target.value)}
                className="font-mono text-xs leading-relaxed"
              />
            </FieldRow>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-[11px] text-muted-foreground">
                {internalUpdatedAt ? (
                  <>
                    <ShieldCheck className="mr-1 inline h-3.5 w-3.5 text-emerald-600" />
                    Last updated {new Date(internalUpdatedAt).toLocaleString()}
                    {internalUpdatedBy ? ` by ${internalUpdatedBy}` : ""}
                  </>
                ) : (
                  "Using default SMFTA SHOP server-side protection rules."
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <AButton
                  variant="outline"
                  size="sm"
                  onClick={() => void resetInternal()}
                  disabled={internalResetting || internalSaving}
                >
                  {internalResetting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}{" "}
                  Reset Default
                </AButton>
                <AButton
                  onClick={() => void saveInternal()}
                  disabled={internalSaving || internalResetting}
                >
                  {internalSaving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}{" "}
                  Save Internal AI Instruction
                </AButton>
              </div>
            </div>
          </div>
        )}
      </GlassCard>

      <GlassCard bn="পাবলিক প্রিভিউ" en="Public Footer Preview">
        <div className="glass-panel p-6 text-center">
          <div className="text-xs text-muted-foreground">এভাবে দেখাবে / Preview</div>
          <div className="mt-2 text-sm font-semibold">
            {values.copyright_text || `© ${new Date().getFullYear()} SMFTA SHOP. All rights reserved.`}
          </div>
          <div className="text-[11px] text-muted-foreground">
            Developed by {values.copyright_developer_name || "SMFTA SHOP Team"} ·{" "}
            {values.copyright_email || "bdsaymon2645@gmail.com"}
          </div>
        </div>
      </GlassCard>
    </>
  );
}
