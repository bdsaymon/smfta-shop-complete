import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  Search,
  ShieldCheck,
  Save,
  RotateCcw,
  Download,
  Upload,
  ShieldAlert,
  AlertTriangle,
  Crown,
  History,
  Power,
  PowerOff,
} from "lucide-react";
import { PageHeader, GlassCard, StatCard, InkButton, GhostButton } from "@/components/dashboard/ui";
import { useLang } from "@/lib/lang";
import { useAuth, logActivity } from "@/lib/auth";
import { supabase } from "@/lib/db";
import { DEFAULT_AI_PERMISSIONS } from "@/lib/ai-permissions-defaults";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/ai-permissions")({
  head: () => ({ meta: [{ title: "AI Permission Scope" }] }),
  component: AiPermissionsPage,
});

type Permission = {
  key: string;
  category: string;
  label_en: string;
  label_bn: string;
  description: string | null;
  enabled: boolean;
  risk: "low" | "medium" | "high" | "critical";
  requires_confirmation: boolean;
  updated_at: string;
};

type AuditRow = {
  id: string;
  actor_email: string | null;
  permission_key: string;
  action: string;
  after_value: any;
  created_at: string;
};

const CATEGORY_ORDER = [
  "Database",
  "Storage",
  "Authentication",
  "Roles",
  "Server",
  "AI",
  "Sessions",
  "Security",
  "User Management",
];
const CATEGORY_LABEL_BN: Record<string, string> = {
  Database: "ডাটাবেস",
  Storage: "স্টোরেজ",
  Authentication: "অথেনটিকেশন",
  Roles: "রোল",
  Server: "সার্ভার",
  AI: "এআই",
  Sessions: "সেশন",
  Security: "নিরাপত্তা",
  "User Management": "ইউজার ম্যানেজমেন্ট",
};

const RISK_STYLE: Record<string, string> = {
  low: "bg-mint/70 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200",
  medium: "bg-sky/70 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200",
  high: "bg-peach/70 text-orange-900 dark:bg-orange-500/20 dark:text-orange-200",
  critical: "bg-red-200 text-red-900 dark:bg-red-500/25 dark:text-red-100",
};

function AiPermissionsPage() {
  const { t, lang } = useLang();
  const { isAdmin, isSuperAdmin, user, profile } = useAuth();
  const [rows, setRows] = useState<Permission[]>([]);
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [risk, setRisk] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [showAudit, setShowAudit] = useState(false);
  const [isSuper, setIsSuper] = useState(false);

  const load = async () => {
    setLoading(true);
    setErr(null);
    const { data, error } = await supabase
      .from("ai_permissions")
      .select("*")
      .order("category")
      .order("label_en");
    if (error) setErr(error.message);
    setRows((data ?? []) as Permission[]);
    setIsSuper(isSuperAdmin);
    setDirty({});
    setLoading(false);
  };

  const loadAudit = async () => {
    const { data } = await supabase
      .from("ai_permission_audit")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(80);
    setAudit((data ?? []) as AuditRow[]);
  };

  useEffect(() => {
    load();
  }, [user?.id, isSuperAdmin]);
  useEffect(() => {
    if (showAudit) loadAudit();
  }, [showAudit]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (cat !== "all" && r.category !== cat) return false;
      if (risk !== "all" && r.risk !== risk) return false;
      if (!s) return true;
      return (
        r.key.toLowerCase().includes(s) ||
        r.label_en.toLowerCase().includes(s) ||
        r.label_bn.toLowerCase().includes(s) ||
        (r.description ?? "").toLowerCase().includes(s)
      );
    });
  }, [rows, q, cat, risk]);

  const grouped = useMemo(() => {
    const m = new Map<string, Permission[]>();
    for (const r of filtered) {
      if (!m.has(r.category)) m.set(r.category, []);
      m.get(r.category)!.push(r);
    }
    return CATEGORY_ORDER.filter((c) => m.has(c)).map((c) => [c, m.get(c)!] as const);
  }, [filtered]);

  const stats = useMemo(() => {
    const on = rows.filter((r) => r.enabled).length;
    const crit = rows.filter((r) => r.risk === "critical").length;
    return { total: rows.length, on, off: rows.length - on, crit };
  }, [rows]);

  const toggle = (key: string, next: boolean) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, enabled: next } : r)));
    setDirty((d) => ({ ...d, [key]: true }));
  };

  const bulk = (list: Permission[], next: boolean) => {
    setRows((prev) =>
      prev.map((r) => (list.find((x) => x.key === r.key) ? { ...r, enabled: next } : r)),
    );
    const d = { ...dirty };
    for (const r of list) d[r.key] = true;
    setDirty(d);
  };

  const save = async () => {
    if (!isAdmin && !isSuper) {
      setErr(
        t("শুধু অ্যাডমিন পরিবর্তন করতে পারবে।", "Only admin can save."),
      );
      return;
    }
    setSaving(true);
    setErr(null);
    const changed = rows.filter((r) => dirty[r.key]);
    try {
      for (const r of changed) {
        const { error } = await supabase
          .from("ai_permissions")
          .update({ enabled: r.enabled, updated_by: user?.id ?? null })
          .eq("key", r.key);
        if (error) throw error;
        await supabase.from("ai_permission_audit").insert({
          actor_id: user?.id ?? null,
          actor_email: profile?.email ?? null,
          permission_key: r.key,
          action: r.enabled ? "toggle.on" : "toggle.off",
          after_value: { enabled: r.enabled },
        });
      }
      await logActivity("update_permissions", "ai_permissions", undefined, {
        count: changed.length,
      });
      setDirty({});
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    }
    setSaving(false);
  };

  const enableAllAndSave = async () => {
    if (!isAdmin && !isSuper) {
      setErr(t("শুধু অ্যাডমিন পরিবর্তন করতে পারবে।", "Only admin can save."));
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const { error } = await supabase.from("ai_permissions").upsert(
        DEFAULT_AI_PERMISSIONS.map((p) => ({
          key: p.key,
          category: p.category,
          label_en: p.label_en,
          label_bn: p.label_bn,
          description: p.description,
          enabled: true,
          risk: p.risk,
          requires_confirmation: false,
          updated_by: user?.id ?? null,
        })),
        { onConflict: "key" },
      );
      if (error) throw error;
      await logActivity("grant_all_permissions", "ai_permissions", undefined, {
        count: DEFAULT_AI_PERMISSIONS.length,
      });
      await load();
      toast.success(
        t(
          `Admin AI-কে সব ${DEFAULT_AI_PERMISSIONS.length}টি কাজের অনুমতি দেওয়া হয়েছে।`,
          `Granted all ${DEFAULT_AI_PERMISSIONS.length} Admin AI permissions.`,
        ),
      );
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      setErr(msg);
      toast.error(msg);
    }
    setSaving(false);
  };

  // BUG-11: আগে Reset শুধু load() করত — কিছুই রিসেট হতো না।
  // এখন আসল রিসেট: মাইগ্রেশন সিডের ডিফল্ট ক্যাটালগ
  // (lib/ai-permissions-defaults.ts, ৫২টি পারমিশন) upsert করে
  // ডিফল্টে ফিরিয়ে আনা হয় — অনুপস্থিত রো তৈরি হয়, বদলে যাওয়া
  // enabled/লেবেল ডিফল্টে ফেরে।
  const reset = async () => {
    if (!isAdmin && !isSuper) {
      setErr(
        t("শুধু অ্যাডমিন পরিবর্তন করতে পারবে।", "Only admin can save."),
      );
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const { error } = await supabase
        .from("ai_permissions")
        .upsert(
          DEFAULT_AI_PERMISSIONS.map((p) => ({
            key: p.key,
            category: p.category,
            label_en: p.label_en,
            label_bn: p.label_bn,
            description: p.description,
            enabled: p.enabled,
            risk: p.risk,
            requires_confirmation: p.requires_confirmation,
          })),
          { onConflict: "key" },
        );
      if (error) throw error;
      await load();
      toast.success(
        t(
          `পারমিশন ডিফল্টে ফেরানো হয়েছে (${DEFAULT_AI_PERMISSIONS.length}টি)।`,
          `Permissions reset to defaults (${DEFAULT_AI_PERMISSIONS.length}).`,
        ),
      );
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      setErr(msg);
      toast.error(msg);
    }
    setSaving(false);
  };

  const exportJson = () => {
    const payload = rows.map((r) => ({ key: r.key, enabled: r.enabled }));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-permissions-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importJson = async () => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "application/json";
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text()) as { key: string; enabled: boolean }[];
        const m = new Map(parsed.map((p) => [p.key, !!p.enabled]));
        setRows((prev) => prev.map((r) => (m.has(r.key) ? { ...r, enabled: m.get(r.key)! } : r)));
        const d: Record<string, boolean> = {};
        for (const p of parsed) d[p.key] = true;
        setDirty((cur) => ({ ...cur, ...d }));
      } catch (e: any) {
        setErr(e?.message ?? "Invalid JSON");
      }
    };
    inp.click();
  };

  const dirtyCount = Object.keys(dirty).length;
  const canEdit = isAdmin || isSuper;

  if (!canEdit) {
    return (
      <>
        <PageHeader bn="AI পারমিশন স্কোপ" en="AI Permission Scope" />
        <GlassCard bn="প্রবেশ নিষেধ" en="Access denied">
          <div className="flex items-center gap-3 p-4 text-[13px]">
            <ShieldAlert className="h-5 w-5 text-red-500" />
            {t(
              "শুধু অ্যাডমিন এই পেজ পরিচালনা করতে পারবে।",
              "Only admin can manage this page.",
            )}
          </div>
        </GlassCard>
      </>
    );
  }

  return (
    <>
      <PageHeader
        bn="AI পারমিশন স্কোপ"
        en="AI Permission Scope"
        description="প্রতিটি AI ক্ষমতা ON/OFF দিয়ে নিয়ন্ত্রণ করুন।"
        descriptionEn="Toggle every AI capability ON/OFF."
        actions={
          <div className="hidden md:flex items-center gap-2">
            <GhostButton onClick={enableAllAndSave} className={saving ? "opacity-60" : ""}>
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />{" "}
              {t("সব অনুমতি দিন", "Grant All")}
            </GhostButton>
            <GhostButton onClick={() => setShowAudit((v) => !v)}>
              <History className="h-3.5 w-3.5" /> {t("অডিট", "Audit")}
            </GhostButton>
            <GhostButton onClick={importJson}>
              <Upload className="h-3.5 w-3.5" /> {t("ইমপোর্ট", "Import")}
            </GhostButton>
            <GhostButton onClick={exportJson}>
              <Download className="h-3.5 w-3.5" /> {t("এক্সপোর্ট", "Export")}
            </GhostButton>
            <GhostButton onClick={reset}>
              <RotateCcw className="h-3.5 w-3.5" /> {t("রিসেট", "Reset")}
            </GhostButton>
            <InkButton onClick={save} className={saving ? "opacity-60" : ""}>
              <Save className="h-3.5 w-3.5" /> {t("সেভ", "Save")}
              {dirtyCount ? ` (${dirtyCount})` : ""}
            </InkButton>
          </div>
        }
      />

      {isSuper && (
        <div className="glass-panel flex items-center gap-3 p-3 text-[12.5px]">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-[#ED1C24] to-[#B91C1C] text-white shadow-soft">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <div className="font-bold">
              {t("অ্যাডমিন অ্যাক্সেস চালু", "Admin access active")}
            </div>
            <div className="text-muted-foreground">
              {t(
                "সমস্ত permission auto-approved — নিচের toggle দিয়ে AI অনুমতি নিয়ন্ত্রণ করুন।",
                "All permissions auto-approved — use the toggles below to control AI capabilities.",
              )}
            </div>
          </div>
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <StatCard
          tint="kpi-lavender"
          bn="মোট পারমিশন"
          en="Total Permissions"
          value={String(stats.total)}
        />
        <StatCard tint="kpi-mint" bn="চালু" en="Enabled" value={String(stats.on)} />
        <StatCard tint="kpi-peach" bn="বন্ধ" en="Disabled" value={String(stats.off)} />
        <StatCard tint="kpi-sky" bn="ক্রিটিক্যাল" en="Critical" value={String(stats.crit)} />
      </section>

      <GlassCard bn="ফিল্টার" en="Filters">
        <div className="flex flex-wrap items-center gap-2">
          <div className="hairline flex min-w-[220px] flex-1 items-center gap-2 rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-3 py-1.5 dark:bg-white/10">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("খুঁজুন key, label…", "Search key, label…")}
              className="w-full bg-transparent text-[13px] outline-none"
            />
          </div>
          <select
            value={cat}
            onChange={(e) => setCat(e.target.value)}
            className="hairline rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-3 py-1.5 text-[12px] font-semibold dark:bg-white/10"
          >
            <option value="all">{t("সব ক্যাটাগরি", "All categories")}</option>
            {CATEGORY_ORDER.map((c) => (
              <option key={c} value={c}>
                {lang === "bn" ? CATEGORY_LABEL_BN[c] : c}
              </option>
            ))}
          </select>
          <select
            value={risk}
            onChange={(e) => setRisk(e.target.value)}
            className="hairline rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-3 py-1.5 text-[12px] font-semibold dark:bg-white/10"
          >
            <option value="all">{t("সব রিস্ক", "All risk")}</option>
            <option value="low">{t("লো", "Low")}</option>
            <option value="medium">{t("মিডিয়াম", "Medium")}</option>
            <option value="high">{t("হাই", "High")}</option>
            <option value="critical">{t("ক্রিটিক্যাল", "Critical")}</option>
          </select>
          <button
            onClick={() => bulk(filtered, true)}
            className="hairline inline-flex items-center gap-1 rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-3 py-1.5 text-[12px] font-semibold hover:bg-white dark:bg-white/10"
          >
            <Power className="h-3.5 w-3.5 text-emerald-600" />{" "}
            {t("সব চালু (ফিল্টার্ড)", "Enable filtered")}
          </button>
          <button
            onClick={() => bulk(filtered, false)}
            className="hairline inline-flex items-center gap-1 rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-3 py-1.5 text-[12px] font-semibold hover:bg-white dark:bg-white/10"
          >
            <PowerOff className="h-3.5 w-3.5 text-red-500" />{" "}
            {t("সব বন্ধ (ফিল্টার্ড)", "Disable filtered")}
          </button>
        </div>
      </GlassCard>

      {err && (
        <div className="rounded-2xl bg-red-50 p-3 text-[12px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {err}
        </div>
      )}
      {loading && (
        <div className="text-[12px] text-muted-foreground">{t("লোড হচ্ছে…", "Loading…")}</div>
      )}

      {grouped.map(([category, items]) => (
        <GlassCard
          key={category}
          bn={CATEGORY_LABEL_BN[category] ?? category}
          en={category}
          actions={
            <div className="flex items-center gap-1">
              <button
                onClick={() => bulk(items, true)}
                className="hairline rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-2.5 py-1 text-[11px] font-semibold hover:bg-white dark:bg-white/10"
              >
                {t("সব চালু", "All ON")}
              </button>
              <button
                onClick={() => bulk(items, false)}
                className="hairline rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-2.5 py-1 text-[11px] font-semibold hover:bg-white dark:bg-white/10"
              >
                {t("সব বন্ধ", "All OFF")}
              </button>
            </div>
          }
        >
          <div className="grid gap-2 md:grid-cols-2">
            {items.map((r) => (
              <div
                key={r.key}
                className={`hairline flex items-start gap-3 rounded-2xl p-3 transition-colors ${
                  dirty[r.key] ? "bg-amber-50 dark:bg-amber-500/10" : "bg-white/70 dark:bg-white/5"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-[13px] font-bold">
                      {lang === "bn" ? r.label_bn : r.label_en}
                    </div>
                    <span
                      className={`rounded-full px-1.5 py-[1px] text-[9px] font-bold uppercase ${RISK_STYLE[r.risk]}`}
                    >
                      {r.risk}
                    </span>
                    {r.requires_confirmation && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-[1px] text-[9px] font-bold uppercase text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                        <AlertTriangle className="h-2.5 w-2.5" /> {t("কনফার্ম", "confirm")}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[10.5px] font-mono text-muted-foreground">
                    {r.key}
                  </div>
                  {r.description && (
                    <div className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                      {r.description}
                    </div>
                  )}
                </div>
                <ToggleSwitch checked={r.enabled} onChange={(v) => toggle(r.key, v)} />
              </div>
            ))}
          </div>
        </GlassCard>
      ))}

      {/* Mobile action bar */}
      <div className="glass-panel flex flex-wrap items-center gap-2 p-3 md:hidden">
        <GhostButton onClick={enableAllAndSave} className={saving ? "opacity-60" : ""}>
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> {t("সব অনুমতি দিন", "Grant All")}
        </GhostButton>
        <GhostButton onClick={() => setShowAudit((v) => !v)}>
          <History className="h-3.5 w-3.5" /> {t("অডিট", "Audit")}
        </GhostButton>
        <GhostButton onClick={importJson}>
          <Upload className="h-3.5 w-3.5" /> {t("ইমপোর্ট", "Import")}
        </GhostButton>
        <GhostButton onClick={exportJson}>
          <Download className="h-3.5 w-3.5" /> {t("এক্সপোর্ট", "Export")}
        </GhostButton>
        <GhostButton onClick={reset}>
          <RotateCcw className="h-3.5 w-3.5" /> {t("রিসেট", "Reset")}
        </GhostButton>
        <InkButton onClick={save} className={`ml-auto ${saving ? "opacity-60" : ""}`}>
          <Save className="h-3.5 w-3.5" /> {t("সেভ", "Save")}
          {dirtyCount ? ` (${dirtyCount})` : ""}
        </InkButton>
      </div>

      {showAudit && (
        <GlassCard
          bn="অডিট লগ"
          en="Audit Log"
          actions={
            <button
              onClick={loadAudit}
              className="hairline rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-2.5 py-1 text-[11px] font-semibold hover:bg-white dark:bg-white/10"
            >
              {t("রিফ্রেশ", "Refresh")}
            </button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-wide text-muted-foreground">
                  <th className="px-2 py-2">{t("সময়", "Time")}</th>
                  <th className="px-2 py-2">{t("অ্যাক্টর", "Actor")}</th>
                  <th className="px-2 py-2">{t("পারমিশন", "Permission")}</th>
                  <th className="px-2 py-2">{t("অ্যাকশন", "Action")}</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id} className="border-t border-white/60 dark:border-white/10">
                    <td className="px-2 py-1.5 text-[11px] text-muted-foreground">
                      {new Date(a.created_at).toLocaleString()}
                    </td>
                    <td className="px-2 py-1.5 text-[11.5px]">{a.actor_email ?? "—"}</td>
                    <td className="px-2 py-1.5 font-mono text-[11px]">{a.permission_key}</td>
                    <td className="px-2 py-1.5 text-[11.5px]">{a.action}</td>
                  </tr>
                ))}
                {!audit.length && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-2 py-6 text-center text-[12px] text-muted-foreground"
                    >
                      {t("কোনো লগ নেই।", "No audit entries yet.")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}
    </>
  );
}

function ToggleSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
        checked
          ? "bg-gradient-to-r from-emerald-400 to-emerald-600"
          : "bg-slate-300 dark:bg-white/15"
      }`}
    >
      <span
        className={`absolute top-[2px] h-5 w-5 rounded-full bg-white shadow-soft transition-transform ${checked ? "translate-x-[22px]" : "translate-x-[2px]"}`}
      />
    </button>
  );
}
