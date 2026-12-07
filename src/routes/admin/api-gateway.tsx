import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Copy, KeyRound, RefreshCw, Send, Settings2 } from "lucide-react";
import { toast } from "sonner";
import {
  AButton,
  ABadge,
  AConfirm,
  AField,
  AInput,
  AModal,
  APageHeader,
  APanel,
  ASelect,
  AStat,
  ASwitch,
  AEmpty,
} from "@/components/admin/controls";
import { StatusPill } from "@/components/dashboard/ui";
import {
  listApiLogs,
  listPartners,
  listWebhookDeliveries,
  partnerGatewayStats,
  retryWebhookDelivery,
  rotatePartnerCredentials,
  updatePartner,
} from "@/lib/partners.functions";

export const Route = createFileRoute("/admin/api-gateway")({
  head: () => ({ meta: [{ title: "API Control Center — MSFTA Admin" }] }),
  component: GatewayPage,
});

type PartnerRow = {
  id: string;
  name: string;
  api_key: string | null;
  api_secret: string | null;
  is_enabled: boolean;
  can_read: boolean;
  can_write: boolean;
  scopes: string[] | null;
  rate_limit_per_min: number;
  webhook_url: string | null;
  wallet_balance: number;
  subscription_plan: string;
  subscription_expires_at: string | null;
};

const RATE_OPTIONS = [
  { value: "30", label: "30 / min" },
  { value: "60", label: "60 / min" },
  { value: "120", label: "120 / min" },
  { value: "300", label: "300 / min" },
  { value: "600", label: "600 / min" },
  { value: "1200", label: "1200 / min" },
];

function keyPrefix(apiKey: string | null): string {
  const k = String(apiKey ?? "").trim();
  return k ? `${k.slice(0, 12)}…` : "—";
}

function copyText(text: string, label: string) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard
      .writeText(text)
      .then(() => toast.success(`${label} copied`))
      .catch(() => toast.error("Copy failed"));
  } else {
    toast.error("Clipboard is not available");
  }
}

function GatewayPage() {
  const [stats, setStats] = useState<any>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [hooks, setHooks] = useState<any[]>([]);
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rotateTarget, setRotateTarget] = useState<PartnerRow | null>(null);
  const [rotating, setRotating] = useState(false);
  const [rotated, setRotated] = useState<{ name: string; api_key: string; api_secret: string } | null>(null);
  const [settingsTarget, setSettingsTarget] = useState<PartnerRow | null>(null);
  const [settingsDraft, setSettingsDraft] = useState({
    webhook_url: "",
    rate_limit_per_min: "60",
    is_enabled: true,
    can_read: true,
    can_write: true,
  });
  const [settingsBusy, setSettingsBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [s, l, w, p] = await Promise.all([
        partnerGatewayStats(),
        listApiLogs(),
        listWebhookDeliveries(),
        listPartners(),
      ]);
      setStats(s);
      setLogs(l as any[]);
      setHooks(w as any[]);
      setPartners(p as PartnerRow[]);
      const map: Record<string, string> = {};
      for (const row of p as any[]) map[row.id] = row.name;
      setNames(map);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load gateway data");
    }
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);

  const retry = async (id: string) => {
    try {
      await retryWebhookDelivery({ data: { id } });
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Retry failed");
    }
  };

  const toggleEnabled = async (partner: PartnerRow, enabled: boolean) => {
    try {
      await updatePartner({ data: { id: partner.id, is_enabled: enabled } });
      setPartners((prev) =>
        prev.map((p) => (p.id === partner.id ? { ...p, is_enabled: enabled } : p)),
      );
    } catch (e: any) {
      toast.error(e?.message ?? "Could not update partner");
    }
  };

  const openSettings = (partner: PartnerRow) => {
    setSettingsTarget(partner);
    setSettingsDraft({
      webhook_url: partner.webhook_url ?? "",
      rate_limit_per_min: String(partner.rate_limit_per_min ?? 60),
      is_enabled: partner.is_enabled,
      can_read: partner.can_read,
      can_write: partner.can_write,
    });
  };

  const saveSettings = async () => {
    if (!settingsTarget) return;
    setSettingsBusy(true);
    try {
      await updatePartner({
        data: {
          id: settingsTarget.id,
          webhook_url: settingsDraft.webhook_url.trim() || null,
          rate_limit_per_min: Number(settingsDraft.rate_limit_per_min) || 60,
          is_enabled: settingsDraft.is_enabled,
          can_read: settingsDraft.can_read,
          can_write: settingsDraft.can_write,
        },
      });
      toast.success("Partner settings saved");
      setSettingsTarget(null);
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not save partner settings");
    } finally {
      setSettingsBusy(false);
    }
  };

  const doRotate = async () => {
    if (!rotateTarget) return;
    setRotating(true);
    try {
      const res = await rotatePartnerCredentials({ data: { id: rotateTarget.id } });
      setRotated({ name: rotateTarget.name, api_key: res.api_key, api_secret: res.api_secret });
      setRotateTarget(null);
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Rotation failed");
    } finally {
      setRotating(false);
    }
  };

  const errorRate =
    stats && stats.requests24h > 0
      ? `${((stats.errors24h / stats.requests24h) * 100).toFixed(1)}%`
      : "0%";

  return (
    <>
      <APageHeader
        crumbs={[{ label: "Admin" }, { label: "API Gateway" }]}
        title="API Control Center"
        description="সব পার্টনার রিকোয়েস্ট, ওয়েবহুক ও হেলথ এক জায়গায়।"
        actions={
          <AButton variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </AButton>
        }
      />

      {error && (
        <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <AStat label="Partners" value={String(stats?.partners ?? 0)} />
        <AStat label="Requests 24h" value={String(stats?.requests24h ?? 0)} />
        <AStat label="Errors 24h" value={String(stats?.errors24h ?? 0)} delta={errorRate} deltaTone="down" />
        <AStat label="API orders" value={String(stats?.partnerOrders ?? 0)} />
        <AStat label="Pending hooks" value={String(stats?.pendingWebhooks ?? 0)} />
      </section>

      <APanel
        title="API keys"
        subtitle="One key pair per partner. Only the key prefix is ever shown — the full secret is revealed once, right after rotation."
      >
        {partners.length === 0 && !loading ? (
          <AEmpty
            title="No partners yet"
            description="Partners are created from the Partner API page — their keys will appear here."
          />
        ) : (
          <div className="space-y-3">
            {partners.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3"
              >
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ED1C24]/10 text-[#ED1C24] dark:text-red-300">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-bold">{p.name}</span>
                    <ABadge tone={p.is_enabled ? "success" : "neutral"} dot>
                      {p.is_enabled ? "Enabled" : "Disabled"}
                    </ABadge>
                    <ABadge tone="neutral">{p.subscription_plan ?? "free"}</ABadge>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      Key: <code className="font-mono">{keyPrefix(p.api_key)}</code>
                    </span>
                    <span>Rate: {p.rate_limit_per_min ?? 60}/min</span>
                    <span className="min-w-0 truncate">
                      Webhook: {p.webhook_url ? p.webhook_url : "—"}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ASwitch
                    checked={p.is_enabled}
                    onChange={(v) => void toggleEnabled(p, v)}
                  />
                  <AButton
                    variant="outline"
                    size="sm"
                    onClick={() => copyText(keyPrefix(p.api_key), "Key prefix")}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy prefix
                  </AButton>
                  <AButton variant="outline" size="sm" onClick={() => openSettings(p)}>
                    <Settings2 className="h-3.5 w-3.5" /> Settings
                  </AButton>
                  <AButton
                    variant="outline"
                    size="sm"
                    onClick={() => setRotateTarget(p)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Regenerate
                  </AButton>
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-[11px] text-muted-foreground">
          Regenerating issues a brand-new key + secret and invalidates the old pair
          immediately — the partner must update their integration. Full keys are managed
          on the Partner API page; this page only ever shows prefixes.
        </p>
      </APanel>

      <APanel title="Webhook deliveries" subtitle="Latest deliveries with retry">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2.5 font-semibold">Partner</th>
                <th className="px-3 py-2.5 font-semibold">Event</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <th className="px-3 py-2.5 font-semibold">Attempts</th>
                <th className="px-3 py-2.5 font-semibold">Last error</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {hooks.map((h) => (
                <tr key={h.id} className="border-t border-border hover:bg-muted/50">
                  <td className="px-3 py-2.5 font-semibold">{names[h.partner_id] ?? "—"}</td>
                  <td className="px-3 py-2.5">{h.event}</td>
                  <td className="px-3 py-2.5">
                    <StatusPill status={h.status === "delivered" ? "complete" : h.status === "failed" ? "cancelled" : "pending"} />
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">{h.attempts}</td>
                  <td className="max-w-[280px] truncate px-3 py-2.5 text-muted-foreground">
                    {h.last_error ?? "—"}
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    {h.status !== "delivered" && (
                      <AButton variant="outline" size="sm" onClick={() => void retry(h.id)}>
                        <Send className="h-3.5 w-3.5" /> Retry
                      </AButton>
                    )}
                  </td>
                </tr>
              ))}
              {hooks.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-sm text-muted-foreground">
                    No webhook deliveries yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </APanel>

      <APanel title="Request log" subtitle="Latest gateway traffic">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2.5 font-semibold">Time</th>
                <th className="px-3 py-2.5 font-semibold">Partner</th>
                <th className="px-3 py-2.5 font-semibold">Endpoint</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <th className="px-3 py-2.5 font-semibold">Time (ms)</th>
                <th className="px-3 py-2.5 font-semibold">Error</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-t border-border hover:bg-muted/50">
                  <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                    {new Date(l.created_at).toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 font-semibold">
                    {names[l.partner_id] ?? l.api_key_prefix ?? "unknown"}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs">
                    {l.method} {l.path}
                  </td>
                  <td
                    className={`px-3 py-2.5 font-bold tabular-nums ${l.status_code >= 400 ? "text-red-600" : "text-emerald-600"}`}
                  >
                    {l.status_code}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">{l.response_ms}</td>
                  <td className="max-w-[240px] truncate px-3 py-2.5 text-muted-foreground">
                    {l.error ?? "—"}
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-sm text-muted-foreground">
                    No API traffic yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </APanel>

      <AConfirm
        open={rotateTarget !== null}
        onClose={() => setRotateTarget(null)}
        onConfirm={() => void doRotate()}
        title="Regenerate API credentials?"
        message={
          <>
            This issues a brand-new key + secret for{" "}
            <b>{rotateTarget?.name}</b> and invalidates the old pair immediately. The
            partner's integration will stop working until they update their key.
          </>
        }
        confirmLabel="Regenerate"
        danger
        busy={rotating}
      />

      <AModal
        open={settingsTarget !== null}
        onClose={() => setSettingsTarget(null)}
        title={`Partner settings — ${settingsTarget?.name ?? ""}`}
        description="Webhook URL, rate limit and access toggles for this partner."
        footer={
          <>
            <AButton variant="ghost" onClick={() => setSettingsTarget(null)}>
              Cancel
            </AButton>
            <AButton onClick={() => void saveSettings()} disabled={settingsBusy}>
              {settingsBusy ? "Saving…" : "Save settings"}
            </AButton>
          </>
        }
      >
        <div className="space-y-4">
          <AField label="Webhook URL" hint="Order events are POSTed to this URL. Leave empty to disable webhooks for this partner.">
            <AInput
              value={settingsDraft.webhook_url}
              onChange={(e) => setSettingsDraft((d) => ({ ...d, webhook_url: e.target.value }))}
              placeholder="https://partner.example.com/webhook"
            />
          </AField>
          <AField label="Rate limit">
            <ASelect
              value={settingsDraft.rate_limit_per_min}
              onChange={(v) => setSettingsDraft((d) => ({ ...d, rate_limit_per_min: v }))}
              options={RATE_OPTIONS}
            />
          </AField>
          <ASwitch
            checked={settingsDraft.is_enabled}
            onChange={(v) => setSettingsDraft((d) => ({ ...d, is_enabled: v }))}
            label="Partner enabled"
            hint="Disabled partners cannot call the API."
          />
          <ASwitch
            checked={settingsDraft.can_read}
            onChange={(v) => setSettingsDraft((d) => ({ ...d, can_read: v }))}
            label="Can read"
            hint="Allow read endpoints (products, orders, wallet)."
          />
          <ASwitch
            checked={settingsDraft.can_write}
            onChange={(v) => setSettingsDraft((d) => ({ ...d, can_write: v }))}
            label="Can write"
            hint="Allow write endpoints (place orders, adjust wallet)."
          />
        </div>
      </AModal>

      <AModal
        open={rotated !== null}
        onClose={() => setRotated(null)}
        title="New credentials — save them now"
        description="These are shown only once. Copy them and give them to the partner — they will never be displayed again."
        footer={
          <AButton onClick={() => setRotated(null)}>Done</AButton>
        }
      >
        {rotated && (
          <div className="space-y-3">
            <AField label={`API key — ${rotated.name}`}>
              <div className="flex gap-2">
                <AInput readOnly value={rotated.api_key} className="font-mono text-xs" />
                <AButton variant="outline" size="sm" onClick={() => copyText(rotated.api_key, "API key")}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </AButton>
              </div>
            </AField>
            <AField label="API secret">
              <div className="flex gap-2">
                <AInput readOnly value={rotated.api_secret} className="font-mono text-xs" />
                <AButton variant="outline" size="sm" onClick={() => copyText(rotated.api_secret, "API secret")}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </AButton>
              </div>
            </AField>
          </div>
        )}
      </AModal>
    </>
  );
}
