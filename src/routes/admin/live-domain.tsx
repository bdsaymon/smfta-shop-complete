import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  Globe,
  RefreshCw,
  Plus,
  Trash2,
  Star,
  Check,
  X,
  Wifi,
  WifiOff,
  Loader2,
} from "lucide-react";
import {
  PageHeader,
  GlassCard,
  InkButton,
  GhostButton,
  TextInput,
  Toggle,
  StatusPill,
} from "@/components/dashboard/ui";
import { AConfirm } from "@/components/admin/controls";
import {
  listDomains,
  saveDomain,
  deleteDomain,
  checkDomains,
} from "@/lib/content-protection.functions";

export const Route = createFileRoute("/admin/live-domain")({
  head: () => ({ meta: [{ title: "Live Domain / ডোমেন চেক" }] }),
  component: LiveDomainPage,
});

type Domain = {
  id: string;
  host: string;
  is_primary: boolean;
  is_active: boolean;
  note: string | null;
  last_checked_at: string | null;
  last_status: string | null;
};

type CheckResult = {
  id: string;
  host: string;
  is_primary: boolean;
  isLocal: boolean;
  checkedUrl: string;
  status: string;
  detail: string;
};

type CheckPayload = {
  checkedAt: string;
  domains: CheckResult[];
  runtime: { envSiteUrl: string; requestHost: string; mode: string };
};

const EMPTY = { host: "", note: "", is_primary: false, is_active: true };

function LiveDomainPage() {
  const [rows, setRows] = useState<Domain[]>([]);
  const [form, setForm] = useState({ ...EMPTY });
  const [checking, setChecking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<CheckPayload | null>(null);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Domain | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows((await listDomains()) as unknown as Domain[]);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load domains");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const runCheck = async () => {
    setChecking(true);
    setError("");
    try {
      const res = (await checkDomains()) as unknown as CheckPayload;
      setResult(res);
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Check failed");
    }
    setChecking(false);
  };

  const create = async () => {
    if (!form.host.trim()) return;
    setBusy("create");
    setError("");
    try {
      await saveDomain({ data: form as never });
      setForm({ ...EMPTY });
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Save failed");
    }
    setBusy("");
  };

  const toggle = async (d: Domain, patch: Partial<Domain>) => {
    setBusy(d.id);
    try {
      await saveDomain({
        data: {
          host: d.host,
          note: d.note,
          is_active: d.is_active,
          is_primary: d.is_primary,
          ...patch,
        } as never,
        id: d.id,
      } as never);
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Update failed");
    }
    setBusy("");
  };

  const confirmRemove = async () => {
    if (!deleteTarget) return;
    const d = deleteTarget;
    setDeleteTarget(null);
    setBusy(d.id);
    try {
      await deleteDomain({ data: { id: d.id } });
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Delete failed");
    }
    setBusy("");
  };

  const statusOf = (host: string) =>
    result?.domains.find((d) => d.host === host) ?? null;

  const anyLocal = result?.domains.some((d) => d.isLocal) ?? false;
  const anyOnline = result?.domains.some((d) => d.status === "online") ?? false;

  return (
    <>
      <PageHeader
        bn="লাইভ ডোমেন চেক"
        en="Live Domain Check"
        actions={
          <InkButton onClick={runCheck} disabled={checking}>
            {checking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {checking ? "Checking…" : "Check now"}
          </InkButton>
        }
      />

      {error && (
        <div className="mb-4 rounded-2xl bg-red-50 p-3 text-[12px] font-semibold text-red-700">
          {error}
        </div>
      )}

      {result && (
        <GlassCard bn="চেকের ফলাফল" en="Last check result">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
                anyOnline
                  ? "bg-emerald-100 text-emerald-800"
                  : anyLocal
                    ? "bg-amber-100 text-amber-800"
                    : "bg-red-100 text-red-700"
              }`}
            >
              {anyOnline ? (
                <Wifi className="h-3 w-3" />
              ) : (
                <WifiOff className="h-3 w-3" />
              )}
              {anyOnline
                ? "A real domain is answering"
                : anyLocal
                  ? "Only a local address is configured — not live yet"
                  : "No domain is answering"}
            </span>
            <span className="text-[11px] font-semibold text-muted-foreground">
              Mode: {result.runtime.mode} · checked{" "}
              {new Date(result.checkedAt).toLocaleString()}
            </span>
            {result.runtime.envSiteUrl && (
              <span className="text-[11px] font-semibold text-muted-foreground">
                VITE_SITE_URL: {result.runtime.envSiteUrl}
              </span>
            )}
          </div>
          {anyLocal && !anyOnline && (
            <p className="mt-3 rounded-xl bg-amber-50 p-3 text-[11px] font-semibold text-amber-800">
              A local address such as 192.168.x.x or localhost only works inside your own
              Wi-Fi. Customers cannot reach it. Add your real domain, point its DNS at this
              host, then run the check again.
            </p>
          )}
        </GlassCard>
      )}

      <GlassCard
        bn="নতুন ডোমেন যোগ করুন"
        en="Add a domain"
        actions={
          <InkButton onClick={create} disabled={busy === "create"}>
            <Plus className="h-3.5 w-3.5" /> {busy === "create" ? "Adding…" : "Add"}
          </InkButton>
        }
      >
        <p className="mb-4 text-[11px] text-muted-foreground">
          Only the domain, no http:// and no trailing path. The check visits it over HTTPS
          and tells you whether the shop actually answers there.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-[11px] font-semibold text-muted-foreground">
            Domain
            <TextInput
              value={form.host}
              onChange={(e) => setForm((f) => ({ ...f, host: e.target.value }))}
              placeholder="shop.example.com"
              className="mt-1"
            />
          </label>
          <label className="text-[11px] font-semibold text-muted-foreground">
            Note
            <TextInput
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              placeholder="Main store"
              className="mt-1"
            />
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold">
            <Toggle
              checked={form.is_primary}
              onChange={(v) => setForm((f) => ({ ...f, is_primary: v }))}
            />
            Primary domain (the one the site uses)
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold">
            <Toggle
              checked={form.is_active}
              onChange={(v) => setForm((f) => ({ ...f, is_active: v }))}
            />
            Include in checks
          </label>
        </div>
      </GlassCard>

      <div className="mt-4 grid gap-4">
        {loading && (
          <GlassCard en="Loading…" bn="লোড হচ্ছে…">
            <p className="text-sm text-muted-foreground">…</p>
          </GlassCard>
        )}

        {!loading && rows.length === 0 && (
          <GlassCard en="No domains yet" bn="কোনো ডোমেন নেই">
            <p className="text-sm text-muted-foreground">
              Add the domain you will actually use, then press Check now to confirm the site
              answers on it.
            </p>
          </GlassCard>
        )}

        {rows.map((d) => {
          const chk = statusOf(d.host);
          return (
            <GlassCard key={d.id} en={d.host} bn={d.host}>
              <div className="flex flex-wrap items-center gap-3">
                <Globe className="h-4 w-4 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold">{d.host}</span>
                    {d.is_primary && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        <Star className="h-3 w-3" /> Primary
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {chk ? (
                      <>
                        <StatusPill status={chk.status} />{" "}
                        <code className="ms-1">{chk.detail}</code>{" "}
                        <span className="ms-1">
                          {chk.isLocal ? "local address" : "public domain"}
                        </span>
                      </>
                    ) : d.last_status ? (
                      <>
                        Last check: <StatusPill status={d.last_status} />{" "}
                        {d.last_checked_at &&
                          new Date(d.last_checked_at).toLocaleString()}
                      </>
                    ) : (
                      "Not checked yet"
                    )}
                  </div>
                  {d.note && (
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {d.note}
                    </div>
                  )}
                </div>

                <div className="ms-auto flex flex-wrap items-center gap-2">
                  <GhostButton
                    onClick={() => toggle(d, { is_primary: !d.is_primary })}
                  >
                    {d.is_primary ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Star className="h-3.5 w-3.5" />
                    )}
                    {d.is_primary ? "Primary" : "Make primary"}
                  </GhostButton>
                  <GhostButton onClick={() => toggle(d, { is_active: !d.is_active })}>
                    {d.is_active ? (
                      <X className="h-3.5 w-3.5" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    {d.is_active ? "Disable" : "Enable"}
                  </GhostButton>
                  <GhostButton onClick={() => setDeleteTarget(d)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </GhostButton>
                </div>
              </div>
            </GlassCard>
          );
        })}
      </div>
      <AConfirm
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmRemove()}
        title={`Remove ${deleteTarget?.host ?? ""} from the list?`}
        message="This domain will be removed from live domain monitoring."
        confirmLabel="Remove domain"
        danger
        busy={!!busy}
      />
    </>
  );
}