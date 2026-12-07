import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Save, RefreshCw } from "lucide-react";
import {
  AButton,
  AField,
  AInput,
  APageHeader,
  APanel,
  ASwitch,
  ATabs,
  ATabPanel,
  ATextarea,
} from "@/components/admin/controls";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { useLang } from "@/lib/lang";
import { toast } from "sonner";
import {
  getPublicSiteUrl,
  savePublicSiteUrl,
  validatePublicSiteUrl,
} from "@/lib/storefront-url.functions";
import {
  listEnvOverrides,
  saveEnvOverrides,
  envStatus,
} from "@/lib/runtime-env.functions";

export const Route = createFileRoute("/admin/settings")({
  head: () => ({ meta: [{ title: "সেটিংস / Settings" }] }),
  component: SettingsPage,
});

const KEYS = [
  "site_name",
  // v9.2 — ব্র্যান্ডিং হুক (use-site-branding) `site_tagline` কী পড়ে;
  // আগের `tagline` কী-তে সেভ হতো বলে ট্যাগলাইন এডিট ইউজার সাইডে
  // কোনোদিন পৌঁছাত না (AuthBrand site_tagline দেখায়)।
  "site_tagline",
  "logo_url",
  "favicon_url",
  "primary_color",
  "description",
  "currency",
  "payment_required_for_order",
  "allow_cod_or_free_order",
  "order_notice",
  "payment_mandatory_notice",
  "price_adjustment_sar",
  "site_url",
  "wallet_pay_image_url",
  "instant_pay_image_url",
  "instant_pay_extra_percent",
  "wallet_tutorial_video_url",
  "bd_site_url",
  "country_gate_enabled",
  "country_gate_title",
  "country_gate_subtitle",
  "country_gate_bd_note",
  "country_gate_bd_button",
  "support_whatsapp",
  "support_telegram",
  "support_hours",
  "support_email",
  "company_address",
];

const STOREFRONT_URL_KEY = "public_site_url";

/**
 * Storefront public URL.
 *
 * Saved through a server function so validation happens on the server and
 * the write goes through the service-role client. It is deliberately kept
 * out of the KEYS list above: that path upserts straight from the browser
 * with no validation, which is not acceptable for a value the Android app
 * is pointed at.
 */
function StorefrontUrlSection() {
  const { t } = useLang();
  const [value, setValue] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = async () => {
    try {
      const res = await getPublicSiteUrl();
      setValue(res.publicSiteUrl ?? "");
      setLoaded(true);
    } catch (e) {
      setLoaded(true);
      setError(e instanceof Error ? e.message : "Could not load the setting");
    }
  };

  useEffect(() => {
    void load();
  }, []);

  // Re-read when another admin changes app_config. Hook must stay at the
  // top level of the component, not inside useEffect.
  useAdminRealtime(["app_config"], () => void load());

  const onSave = async () => {
    const problem = validatePublicSiteUrl(value);
    if (problem) {
      setError(problem);
      setSaved(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await savePublicSiteUrl({ data: { value } });
      setValue(res.publicSiteUrl);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("সংরক্ষণ করা যায়নি", "Could not save"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <APanel title="Storefront public URL" subtitle="Android SMS app posts payment SMS to this origin">
      <div className="space-y-3">
        <AField label="Storefront public URL">
          <AInput
            value={value}
            placeholder="https://msfta.shop"
            onChange={(e) => {
              setValue(e.target.value);
              setSaved(false);
              setError(null);
            }}
          />
        </AField>
        <p className="text-[11px] text-muted-foreground">
          {t(
            "অ্যান্ড্রয়েড SMS অ্যাপ এই ঠিকানায় পেমেন্ট SMS পাঠাবে। শুধু origin দিন — path বা শেষে স্ল্যাশ নয়। https:// দিয়ে শুরু করতে হবে।",
            "The Android SMS app posts payment SMS to this origin. Enter the origin only — no path, no trailing slash. It must start with https://",
          )}
        </p>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        {saved && !error && (
          <p className="text-xs text-emerald-600">
            {t("সংরক্ষিত হয়েছে", "Saved")}
          </p>
        )}
        <div>
          <AButton onClick={() => void onSave()} disabled={saving || !loaded}>
            <Save className="h-3.5 w-3.5" />
            {saving ? t("সংরক্ষণ হচ্ছে…", "Saving…") : t("সংরক্ষণ", "Save")}
          </AButton>
        </div>
      </div>
    </APanel>
  );
}

function SettingsPage() {
  const [values, setValues] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("general");

  const load = async () => {
    setLoading(true);
    const { data } = await supabase.from("app_config").select("key,value").in("key", KEYS);
    const m: Record<string, any> = {};
    for (const r of data ?? []) {
      const v = r.value;
      m[r.key] = typeof v === "object" && v && "value" in v ? (v as any).value : v;
    }
    setValues(m);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["app_config", "app_settings"], load);

  const set = (k: string, v: any) => setValues((s) => ({ ...s, [k]: v }));

  const configValue = (value: any) => {
    if (value && typeof value === "object") return value;
    return { value: value ?? "" };
  };

  const [savingKey, setSavingKey] = useState<string | null>(null);

  const saveKeys = async (keys: string[], sectionId = "all") => {
    setSavingKey(sectionId);
    setSaving(true);
    const rows = keys.map((k) => ({
      key: k,
      value: configValue(values[k]),
      is_public: true,
    }));
    const { error } = await supabase.from("app_config").upsert(rows, { onConflict: "key" });
    const numeric: Array<[string, any]> = [
      ["price_adjustment_sar", values.price_adjustment_sar],
      ["instant_pay_extra_percent", values.instant_pay_extra_percent],
    ];
    for (const [key, raw] of numeric) {
      if (keys.includes(key) && raw !== undefined && Number.isFinite(Number(raw))) {
        await supabase
          .from("app_settings")
          .upsert({ key, value: Number(raw) }, { onConflict: "key" });
      }
    }
    setSaving(false);
    setSavingKey(null);
    // BUG-12: native alert() নয় — প্যানেলের বাকি জায়গার মতো sonner টোস্ট।
    if (error) toast.error(error.message);
    else toast.success("Saved ✓");
  };

  const save = () => saveKeys(KEYS, "all");

  const SectionSave = ({ id, keys }: { id: string; keys: string[] }) => (
    <AButton variant="outline" size="sm" onClick={() => saveKeys(keys, id)}>
      <Save className="h-3.5 w-3.5" /> {savingKey === id ? "Saving\u2026" : "Save"}
    </AButton>
  );

  return (
    <>
      <APageHeader
        crumbs={[{ label: "Admin" }, { label: "Settings" }]}
        title="Settings"
        description="সাইট, পেমেন্ট, কান্ট্রি গেট ও সাপোর্ট — সব সেটিংস এক জায়গায়।"
        actions={
          <>
            <AButton variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </AButton>
            <AButton onClick={() => void save()} disabled={saving}>
              <Save className="h-3.5 w-3.5" /> {savingKey === "all" ? "Saving…" : "Save all"}
            </AButton>
          </>
        }
      />

      <ATabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "general", label: "General" },
          { value: "store", label: "Store & Payments" },
          { value: "gate", label: "Country Gate" },
          { value: "contact", label: "Contact & Support" },
          { value: "env", label: "Environment" },
        ]}
      >
        <ATabPanel value="general">
          <div className="space-y-4">
            <APanel title="Site information" actions={<SectionSave id="site" keys={["site_name", "site_tagline", "logo_url", "favicon_url", "primary_color", "description", "currency", "price_adjustment_sar"]} />}>
              <div className="space-y-4">
                <AField label="Site name">
                  <AInput value={values.site_name || ""} onChange={(e) => set("site_name", e.target.value)} />
                </AField>
                <AField label="Tagline">
                  <AInput value={values.site_tagline || ""} onChange={(e) => set("site_tagline", e.target.value)} />
                </AField>
                {/* v9.2 — ব্র্যান্ডিং কী-গুলোর অ্যাডমিন UI ছিল না (শুধু AI
                    টুল বদলাতে পারত): লোগো, ফ্যাভিকন ও মূল রঙ এখন এখান
                    থেকে বদলানো যায় — Header/Footer/থিম সেটাই পড়ে। */}
                <AField label="Logo URL">
                  <AInput value={values.logo_url || ""} onChange={(e) => set("logo_url", e.target.value)} placeholder="https://.../logo.png" />
                </AField>
                <AField label="Favicon URL">
                  <AInput value={values.favicon_url || ""} onChange={(e) => set("favicon_url", e.target.value)} placeholder="https://.../favicon.png" />
                </AField>
                <AField label="Primary color">
                  <AInput value={values.primary_color || ""} onChange={(e) => set("primary_color", e.target.value)} placeholder="#ED1C24" />
                </AField>
                <AField label="Description">
                  <ATextarea rows={2} value={values.description || ""} onChange={(e) => set("description", e.target.value)} />
                </AField>
                <AField label="Currency">
                  <AInput value={values.currency || ""} onChange={(e) => set("currency", e.target.value)} />
                </AField>
                <AField label="Price adjustment (৳)">
                  <AInput type="number" value={values.price_adjustment_sar ?? ""} onChange={(e) => set("price_adjustment_sar", e.target.value)} />
                </AField>
              </div>
            </APanel>

            {/* M-2 — আগের ৪টি টগল (maintenance_mode, auto_approve_orders,
                sms_alerts, session_timeout_min) কোথাও পড়া হতো না — ডেড ছিল।
                আসল মেইনটেন্যান্স নিয়ন্ত্রণ /admin/maintenance-এ, তাই এখানে
                শুধু সেই পেজের লিংক থাকে। */}
            <APanel title="System update / মেইনটেন্যান্স">
              <p className="text-sm text-muted-foreground">
                সিস্টেম আপডেট (মেইনটেন্যান্স) চালু/বন্ধ, ছবি, কাউন্টডাউন ও নোট —
                সব /admin/maintenance পেজ থেকে নিয়ন্ত্রণ করা হয়।
              </p>
              <a
                href="/admin/maintenance"
                className="mt-3 inline-flex h-9 items-center rounded-lg bg-[#ED1C24] px-4 text-sm font-bold text-white hover:bg-red-700"
              >
                মেইনটেন্যান্স পেজ খুলুন
              </a>
            </APanel>
          </div>
        </ATabPanel>

        <ATabPanel value="store">
          <div className="space-y-4">
            <StorefrontUrlSection />

            <APanel title="Payment / order rules" actions={<SectionSave id="rules" keys={["payment_required_for_order", "allow_cod_or_free_order", "order_notice", "payment_mandatory_notice"]} />}>
              <div className="space-y-5">
                <ASwitch
                  checked={!!values.payment_required_for_order}
                  onChange={(v) => set("payment_required_for_order", v)}
                  label="Payment required for order"
                  hint="Customers must pay before an order is placed."
                />
                <ASwitch
                  checked={!!values.allow_cod_or_free_order}
                  onChange={(v) => set("allow_cod_or_free_order", v)}
                  label="Allow COD / free order"
                  hint="Allow cash-on-delivery or zero-price orders."
                />
                <AField label="Order notice">
                  <ATextarea rows={2} value={values.order_notice || ""} onChange={(e) => set("order_notice", e.target.value)} />
                </AField>
                <AField label="Payment mandatory notice">
                  <ATextarea rows={2} value={values.payment_mandatory_notice || ""} onChange={(e) => set("payment_mandatory_notice", e.target.value)} />
                </AField>
              </div>
            </APanel>

            <APanel title="Payment method images (URL)" actions={<SectionSave id="payimg" keys={["wallet_pay_image_url", "instant_pay_image_url", "instant_pay_extra_percent", "wallet_tutorial_video_url"]} />}>
              <div className="space-y-4">
                <AField label="Wallet Pay image URL">
                  <AInput value={values.wallet_pay_image_url || ""} onChange={(e) => set("wallet_pay_image_url", e.target.value)} placeholder="https://..." />
                </AField>
                <AField label="Instant Pay image URL">
                  <AInput value={values.instant_pay_image_url || ""} onChange={(e) => set("instant_pay_image_url", e.target.value)} placeholder="https://..." />
                </AField>
                {/* v9.2 — ওয়ালেট টিউটোরিয়াল ভিডিও ইউজার সাইডে (/wallet)
                    পড়া হতো, কিন্তু সেট করার কোনো অ্যাডমিন UI ছিল না। */}
                <AField label="Wallet tutorial video URL">
                  <AInput value={values.wallet_tutorial_video_url || ""} onChange={(e) => set("wallet_tutorial_video_url", e.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
                </AField>
                <AField label="Instant Pay extra %">
                  <AInput type="number" value={values.instant_pay_extra_percent ?? ""} onChange={(e) => set("instant_pay_extra_percent", Number(e.target.value) || 0)} />
                </AField>
              </div>
            </APanel>

            <APanel title="Site URL (Referral)" actions={<SectionSave id="siteurl" keys={["site_url"]} />}>
              <AField label="Custom domain URL">
                <AInput value={values.site_url || ""} onChange={(e) => set("site_url", e.target.value)} placeholder="https://yourdomain.com" />
              </AField>
            </APanel>
          </div>
        </ATabPanel>

        <ATabPanel value="gate">
          <APanel
            title="Country gate"
            actions={
              <SectionSave
                id="gate"
                keys={[
                  "bd_site_url",
                  "country_gate_enabled",
                  "country_gate_title",
                  "country_gate_subtitle",
                  "country_gate_bd_note",
                  "country_gate_bd_button",
                ]}
              />
            }
          >
            <div className="space-y-5">
              <ASwitch
                checked={values.country_gate_enabled !== false && values.country_gate_enabled !== "false"}
                onChange={(v) => set("country_gate_enabled", v)}
                label="Show country gate"
                hint="Ask visitors to choose their country before entering the shop."
              />
              <AField label="Bangladesh site URL">
                <AInput value={values.bd_site_url || ""} onChange={(e) => set("bd_site_url", e.target.value)} placeholder="https://bd.yourdomain.com" />
              </AField>
              <AField label="Gate title">
                <AInput value={values.country_gate_title || ""} onChange={(e) => set("country_gate_title", e.target.value)} placeholder="Choose your country" />
              </AField>
              <AField label="Gate subtitle">
                <AInput value={values.country_gate_subtitle || ""} onChange={(e) => set("country_gate_subtitle", e.target.value)} placeholder="Select your country / اختر بلدك" />
              </AField>
              <AField label="Bangladesh note">
                <ATextarea rows={2} value={values.country_gate_bd_note || ""} onChange={(e) => set("country_gate_bd_note", e.target.value)} placeholder="If you want to visit the Bangladesh website, click the button below." />
              </AField>
              <AField label="Bangladesh button label">
                <AInput value={values.country_gate_bd_button || ""} onChange={(e) => set("country_gate_bd_button", e.target.value)} placeholder="Go to Bangladesh website" />
              </AField>
            </div>
          </APanel>
        </ATabPanel>

        <ATabPanel value="contact">
          <APanel title="Contact & support" actions={<SectionSave id="support" keys={["support_whatsapp", "support_telegram", "support_hours", "support_email", "company_address"]} />}>
            <div className="space-y-4">
              <AField label="WhatsApp helpline">
                <AInput value={values.support_whatsapp || ""} onChange={(e) => set("support_whatsapp", e.target.value)} placeholder="+9665XXXXXXXX or https://wa.me/9665XXXXXXXX" />
              </AField>
              <AField label="Telegram helpline">
                <AInput value={values.support_telegram || ""} onChange={(e) => set("support_telegram", e.target.value)} placeholder="@msftashop or https://t.me/msftashop" />
              </AField>
              <AField label="Response hours">
                <AInput value={values.support_hours || ""} onChange={(e) => set("support_hours", e.target.value)} placeholder="9:00 AM - 12:00 AM (daily)" />
              </AField>
              <AField label="Support email">
                <AInput value={values.support_email || ""} onChange={(e) => set("support_email", e.target.value)} placeholder="msftashop@gmail.com" />
              </AField>
              <AField label="Company address">
                <ATextarea rows={2} value={values.company_address || ""} onChange={(e) => set("company_address", e.target.value)} placeholder="Street, City, Country" />
              </AField>
            </div>
          </APanel>
        </ATabPanel>

        <ATabPanel value="env">
          <EnvSection />
        </ATabPanel>
      </ATabs>
    </>
  );
}

type EnvRow = {
  key: string;
  value: string;
  isSecret: boolean;
  fromProcess: boolean;
};

type EnvStatus = {
  connected: boolean;
  usingPlaceholder: boolean;
  siteUrl: string;
};

/**
 * Admin-managed environment variables.
 *
 * Values are stored in app_config (never in the browser), secrets arrive
 * masked and are left untouched unless you actually type a new value.
 * Saving applies immediately — no server restart.
 */
function EnvSection() {
  const [rows, setRows] = useState<EnvRow[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<EnvStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const [list, st] = await Promise.all([listEnvOverrides(), envStatus()]);
      setRows(list as EnvRow[]);
      setStatus(st as EnvStatus);
      const d: Record<string, string> = {};
      for (const r of list as EnvRow[]) d[r.key] = "";
      setDraft(d);
      setMsg("");
    } catch (e: any) {
      setMsg(e?.message ?? "Failed to load environment");
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    setBusy(true);
    setMsg("");
    try {
      // Only send keys the admin actually typed into.
      const values: Record<string, string> = {};
      for (const [k, v] of Object.entries(draft)) {
        if (v && v.trim()) values[k] = v.trim();
      }
      const res = (await saveEnvOverrides({ data: { values } })) as {
        saved: string[];
        rejected: string[];
      };
      setMsg(
        res.saved.length
          ? `Saved ${res.saved.length} value(s): ${res.saved.join(", ")}`
          : "Nothing changed.",
      );
      await load();
    } catch (e: any) {
      setMsg(e?.message ?? "Save failed");
    }
    setBusy(false);
  };

  return (
    <APanel
      title="Environment / API keys"
      subtitle="Server-side secrets are stored in the database and masked on screen"
      actions={
        <AButton onClick={() => void save()} disabled={busy}>
          <Save className="h-3.5 w-3.5" /> {busy ? "Saving…" : "Apply"}
        </AButton>
      }
    >
      {status && (
        <div
          className={`mb-4 rounded-xl px-3 py-2 text-[11px] font-semibold ${
            status.connected
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "bg-red-500/10 text-red-700 dark:text-red-300"
          }`}
        >
          {status.connected
            ? "Connected to a real Supabase project. Changes apply immediately."
            : "No usable Supabase credentials yet. Add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY below."}
        </div>
      )}

      <p className="mb-4 text-[11px] text-muted-foreground">
        Server-side secrets are stored in the database and masked on screen — leave a
        masked field blank to keep the stored value. A value set by the hosting
        dashboard always wins over the panel. No restart needed.
      </p>

      {loading && <p className="text-sm text-muted-foreground">Loading…</p>}

      <div className="space-y-4">
        {rows.map((r) => (
          <AField key={r.key} label={r.key}>
            <AInput
              type={r.isSecret ? "password" : "text"}
              autoComplete="off"
              value={draft[r.key] ?? ""}
              onChange={(e) => setDraft((d) => ({ ...d, [r.key]: e.target.value }))}
              placeholder={r.value ? `•••• current: ${r.value}` : "not set"}
            />
            {r.fromProcess && (
              <span className="mt-1 block text-[10px] font-semibold text-muted-foreground">
                Set by environment — the panel will not overwrite it
              </span>
            )}
          </AField>
        ))}
      </div>

      {msg && (
        <p className="mt-3 text-[11px] font-semibold text-muted-foreground">{msg}</p>
      )}
    </APanel>
  );
}
