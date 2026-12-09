import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Database,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Star,
  Loader2,
  Server,
} from "lucide-react";
import { PageHeader, GlassCard, InkButton, GhostButton } from "@/components/dashboard/ui";
import { AConfirm } from "@/components/admin/controls";
import { useLang } from "@/lib/lang";
import { useAuth } from "@/lib/auth";
import {
  listShards,
  addShard,
  deleteShard,
  updateShard,
  testShardConnection,
  refreshShardUsage,
  getActiveWriteShard,
  getShardRoutingFlag,
  setShardRoutingFlag,
  getSchemaBundleInfo,
  applyShardSchema,
} from "@/lib/shards.functions";

export const Route = createFileRoute("/admin/databases")({
  head: () => ({ meta: [{ title: "Databases / ডাটাবেস" }] }),
  component: DatabasesPage,
});

const fmtBytes = (n: number) => {
  const b = Number(n ?? 0);
  if (b <= 0) return "0 MB";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), units.length - 1);
  return `${(b / 1024 ** i).toFixed(i >= 2 ? 2 : 0)} ${units[i]}`;
};

/** Percent full for a shard, using the worse of the row and byte quotas. */
function shardStats(s: any) {
  const rows = Number(s?.row_count ?? 0);
  const maxRows = Number(s?.max_rows ?? 0);
  const bytes = Number(s?.byte_count ?? 0);
  const maxBytes = Number(s?.max_bytes ?? 0);
  const rowPct = maxRows > 0 ? (rows / maxRows) * 100 : 0;
  const bytePct = maxBytes > 0 ? (bytes / maxBytes) * 100 : 0;
  const pct = Math.max(rowPct, bytePct, Number(s?.usage_percent ?? 0));
  return {
    rows,
    maxRows,
    bytes,
    maxBytes,
    rowPct,
    bytePct,
    percentFull: Math.min(Math.max(pct, 0), 100),
    rowsLeft: Math.max(maxRows - rows, 0),
    bytesLeft: Math.max(maxBytes - bytes, 0),
  };
}

function DatabasesPage() {
  const { t } = useLang();
  const { isAdmin, loading: authLoading } = useAuth();
  const router = useRouter();
  const list = useServerFn(listShards);
  const active = useServerFn(getActiveWriteShard);
  const getFlag = useServerFn(getShardRoutingFlag);
  const setFlag = useServerFn(setShardRoutingFlag);
  const getBundle = useServerFn(getSchemaBundleInfo);

  const shardsQ = useQuery({
    queryKey: ["db_shards"],
    queryFn: () => list(),
    enabled: isAdmin,
  });
  const activeQ = useQuery({
    queryKey: ["db_shards", "active"],
    queryFn: () => active(),
    enabled: isAdmin,
  });
  const flagQ = useQuery({
    queryKey: ["shard_routing_flag"],
    queryFn: () => getFlag(),
    enabled: isAdmin,
  });
  const bundleQ = useQuery({
    queryKey: ["schema_bundle_info"],
    queryFn: () => getBundle(),
    enabled: isAdmin,
  });

  const [addOpen, setAddOpen] = useState(false);
  const [bootstrapOpen, setBootstrapOpen] = useState(false);
  const [flipping, setFlipping] = useState(false);

  const refresh = () => {
    shardsQ.refetch();
    activeQ.refetch();
    flagQ.refetch();
  };

  if (authLoading) {
    return (
      <div className="grid place-items-center p-10 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <>
        <PageHeader bn="ডাটাবেস" en="Databases" />
        <GlassCard>
          <div className="p-6 text-center text-sm text-muted-foreground">
            {t("এই পেজ শুধু অ্যাডমিনদের জন্য।", "This page is admin-only.")}
          </div>
        </GlassCard>
      </>
    );
  }

  const shards = shardsQ.data ?? [];
  const activeShard = activeQ.data;
  const routingOn = !!flagQ.data?.enabled;
  const bundleInfo = bundleQ.data;

  const totals = shards.reduce(
    (acc: any, s: any) => {
      const st = shardStats(s);
      acc.rows += st.rows;
      acc.maxRows += st.maxRows;
      acc.bytes += st.bytes;
      acc.maxBytes += st.maxBytes;
      acc.rowsLeft += st.rowsLeft;
      acc.bytesLeft += st.bytesLeft;
      return acc;
    },
    { rows: 0, maxRows: 0, bytes: 0, maxBytes: 0, rowsLeft: 0, bytesLeft: 0 },
  );
  const availableCount = shards.filter((s: any) => s.is_active && !s.is_full).length;

  const toggleRouting = async () => {
    setFlipping(true);
    try {
      await setFlag({ data: { enabled: !routingOn } });
      await flagQ.refetch();
    } finally {
      setFlipping(false);
    }
  };

  return (
    <>
      <PageHeader
        bn="ডাটাবেস shards"
        en="Database Shards"
        description={t(
          "একাধিক Supabase project যোগ করুন — একটা পূর্ণ হলে পরের টায় নতুন data auto save হবে।",
          "Connect multiple Supabase projects — new data auto-routes to the next when one fills up.",
        )}
        actions={
          <>
            <GhostButton onClick={refresh}>
              <RefreshCw className={`h-3.5 w-3.5 ${shardsQ.isFetching ? "animate-spin" : ""}`} />
              {t("রিফ্রেশ", "Refresh")}
            </GhostButton>
            <GhostButton onClick={() => setBootstrapOpen(true)}>
              <Server className="h-3.5 w-3.5" /> {t("Bootstrap SQL", "Bootstrap SQL")}
            </GhostButton>
            <InkButton onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> {t("Shard যোগ করুন", "Add shard")}
            </InkButton>
          </>
        }
      />

      <GlassCard>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {t("অটো রাউটিং", "Auto shard routing")}
            </div>
            <div className="mt-0.5 text-sm font-bold">
              {routingOn
                ? t(
                    "চালু — নতুন writes shard পূর্ণ হলে next-এ যাবে",
                    "ON — new writes overflow to the next shard automatically",
                  )
                : t(
                    "বন্ধ — সব writes primary shard-এ যাচ্ছে",
                    "OFF — every write stays on the primary shard",
                  )}
            </div>
            {bundleInfo && (
              <div className="mt-1 text-[11px] text-muted-foreground">
                {t("স্কিমা বান্ডল", "Schema bundle")}: {bundleInfo.count} files ·{" "}
                {(bundleInfo.bytes / 1024).toFixed(1)} KB
              </div>
            )}
          </div>
          <button
            onClick={toggleRouting}
            disabled={flipping || flagQ.isLoading}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold shadow-soft transition ${
              routingOn
                ? "bg-emerald-500 text-white hover:bg-emerald-600"
                : "bg-muted text-foreground hover:bg-muted/80"
            }`}
          >
            {flipping ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            {routingOn ? t("বন্ধ করুন", "Turn OFF") : t("চালু করুন", "Turn ON")}
          </button>
        </div>
      </GlassCard>

      <div className="grid gap-4 md:grid-cols-4">
        <GlassCard bn="সক্রিয় শার্ড" en="Active write shard">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-[#ED1C24] to-[#C8102E] text-white shadow-soft">
              <Server className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold">
                {activeShard?.name ?? t("প্রাইমারি", "Primary")}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {activeShard
                  ? `${activeShard.usage_percent}% ${t("ব্যবহৃত", "used")}`
                  : t("কোনো extra shard active নেই", "No extra shard active")}
              </div>
            </div>
          </div>
        </GlassCard>

        <GlassCard bn="মোট shards" en="Total shards">
          <div className="text-3xl font-extrabold tracking-tight">{shards.length}</div>
          <div className="text-[11px] text-muted-foreground">
            {shards.filter((s: any) => s.is_active && !s.is_full).length} {t("active", "active")} ·{" "}
            {shards.filter((s: any) => s.is_full).length} {t("full", "full")}
          </div>
        </GlassCard>

        <GlassCard bn="মোট rows" en="Total rows stored">
          <div className="text-3xl font-extrabold tracking-tight">
            {totals.rows.toLocaleString()}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {t("ক্যাপাসিটি", "capacity")} {totals.maxRows.toLocaleString()} ·{" "}
            {totals.maxRows > 0
              ? `${((totals.rows / totals.maxRows) * 100).toFixed(1)}% ${t("পূর্ণ", "full")}`
              : "—"}
          </div>
        </GlassCard>

        <GlassCard bn="অবশিষ্ট জায়গা" en="Remaining space">
          <div className="text-3xl font-extrabold tracking-tight">
            {totals.rowsLeft.toLocaleString()}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {t("rows বাকি", "rows free")} · {fmtBytes(totals.bytesLeft)} /{" "}
            {fmtBytes(totals.maxBytes)} {t("স্টোরেজ", "storage")}
          </div>
          <div className="mt-2 text-[11px] text-muted-foreground">
            {t("উপলব্ধ shards", "available shards")}: {availableCount} · {t("পূর্ণ", "full")}:{" "}
            {shards.filter((s: any) => s.is_full).length}
          </div>
        </GlassCard>
      </div>

      <GlassCard bn="সংযুক্ত ডাটাবেস" en="Connected databases">
        {shards.length === 0 ? (
          <div className="hairline rounded-2xl bg-white/60 p-8 text-center dark:bg-white/5">
            <Database className="mx-auto h-8 w-8 text-muted-foreground" />
            <div className="mt-2 text-sm font-semibold">{t("কোনো shard নেই", "No shards yet")}</div>
            <div className="mt-1 text-xs text-muted-foreground">
              {t(
                "Add shard বাটনে click করে নতুন Supabase project যোগ করুন।",
                "Click 'Add shard' to connect a Supabase project.",
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {shards.map((s: any) => (
              <ShardRow key={s.id} shard={s} onChange={refresh} />
            ))}
          </div>
        )}
      </GlassCard>

      {addOpen && <AddShardDialog onClose={() => setAddOpen(false)} onDone={refresh} />}
      {bootstrapOpen && <BootstrapDialog onClose={() => setBootstrapOpen(false)} />}
    </>
  );
}

function ShardRow({ shard, onChange }: { shard: any; onChange: () => void }) {
  const { t } = useLang();
  const refresh = useServerFn(refreshShardUsage);
  const del = useServerFn(deleteShard);
  const upd = useServerFn(updateShard);
  const applySchema = useServerFn(applyShardSchema);
  const [busy, setBusy] = useState(false);
  const [applyResult, setApplyResult] = useState<any>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmApplyOpen, setConfirmApplyOpen] = useState(false);

  const doRefresh = async () => {
    setBusy(true);
    try {
      await refresh({ data: { id: shard.id } });
      onChange();
    } finally {
      setBusy(false);
    }
  };
  const doDelete = async () => {
    setConfirmDeleteOpen(false);
    setBusy(true);
    try {
      await del({ data: { id: shard.id } });
      onChange();
    } finally {
      setBusy(false);
    }
  };
  const togglePrimary = async () => {
    setBusy(true);
    try {
      await upd({ data: { id: shard.id, is_primary: !shard.is_primary } });
      onChange();
    } finally {
      setBusy(false);
    }
  };
  const toggleActive = async () => {
    setBusy(true);
    try {
      await upd({ data: { id: shard.id, is_active: !shard.is_active } });
      onChange();
    } finally {
      setBusy(false);
    }
  };
  const doApplySchema = async () => {
    setConfirmApplyOpen(false);
    setBusy(true);
    setApplyResult(null);
    try {
      const r = await applySchema({ data: { id: shard.id } });
      setApplyResult(r);
      onChange();
    } catch (e: any) {
      setApplyResult({ ok: false, error: e?.message });
    } finally {
      setBusy(false);
    }
  };

  const st = shardStats(shard);
  const usage = st.percentFull;
  const barColor = usage > 90 ? "bg-red-500" : usage > 70 ? "bg-amber-500" : "bg-emerald-500";

  return (
    <div className="hairline rounded-2xl bg-white/70 p-4 dark:bg-white/5">
      <div className="flex items-start gap-3">
        <div
          className={`mt-1 grid h-10 w-10 place-items-center rounded-2xl ${shard.is_active ? "bg-gradient-to-br from-accent to-lavender" : "bg-muted"} text-white shadow-soft`}
        >
          <Database className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="truncate text-sm font-bold">{shard.name}</div>
            {shard.is_primary && (
              <span className="hairline rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                <Star className="mr-0.5 inline h-2.5 w-2.5" />
                {t("প্রাইমারি", "Primary")}
              </span>
            )}
            {shard.is_full ? (
              <span className="hairline rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700 dark:bg-red-500/20 dark:text-red-300">
                {t("পূর্ণ", "Full")}
              </span>
            ) : shard.is_active ? (
              <span className="hairline rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                <CheckCircle2 className="mr-0.5 inline h-2.5 w-2.5" />
                {t("সক্রিয়", "Active")}
              </span>
            ) : (
              <span className="hairline rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                {t("বন্ধ", "Paused")}
              </span>
            )}
          </div>
          <div className="mt-0.5 truncate font-mono text-[10.5px] text-muted-foreground">
            {shard.supabase_url}
          </div>
          <div className="mt-2">
            <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
              <span>
                {st.rows.toLocaleString()} / {st.maxRows.toLocaleString()} rows
              </span>
              <span className="font-semibold">
                {usage.toFixed(1)}% {t("পূর্ণ", "full")}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/5 dark:bg-white/10">
              <div className={`h-full ${barColor}`} style={{ width: `${usage}%` }} />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: t("পূর্ণ", "Percent full"), value: `${usage.toFixed(1)}%` },
                {
                  label: t("অবশিষ্ট rows", "Rows remaining"),
                  value: st.maxRows > 0 ? st.rowsLeft.toLocaleString() : "—",
                },
                {
                  label: t("অবশিষ্ট স্টোরেজ", "Storage remaining"),
                  value: st.maxBytes > 0 ? fmtBytes(st.bytesLeft) : "—",
                },
                {
                  label: t("মোট ক্যাপাসিটি", "Total capacity"),
                  value: `${st.maxRows.toLocaleString()} rows${st.maxBytes > 0 ? ` · ${fmtBytes(st.maxBytes)}` : ""}`,
                },
              ].map((m) => (
                <div
                  key={m.label}
                  className="hairline rounded-xl bg-white/60 px-2.5 py-2 dark:bg-white/5"
                >
                  <div className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    {m.label}
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] font-bold">{m.value}</div>
                </div>
              ))}
            </div>
            <div className="mt-1.5 text-[10.5px] text-muted-foreground">
              {t("স্টোরেজ ব্যবহৃত", "Storage used")}: {fmtBytes(st.bytes)}
              {st.maxBytes > 0 ? ` / ${fmtBytes(st.maxBytes)} (${st.bytePct.toFixed(1)}%)` : ""} ·{" "}
              {shard.is_full
                ? t("নতুন write নেবে না", "not accepting new writes")
                : shard.is_active
                  ? t("write-এর জন্য উপলব্ধ", "available for writes")
                  : t("paused", "paused")}
            </div>
          </div>
          {shard.notes && (
            <div className="mt-2 text-[10.5px] text-muted-foreground">{shard.notes}</div>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <GhostButton onClick={doRefresh}>
          <RefreshCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
          {t("যাচাই", "Poll usage")}
        </GhostButton>
        <GhostButton onClick={togglePrimary}>
          <Star className="h-3 w-3" />
          {shard.is_primary
            ? t("প্রাইমারি সরান", "Unset primary")
            : t("প্রাইমারি করুন", "Set primary")}
        </GhostButton>
        <GhostButton onClick={toggleActive}>
          {shard.is_active ? t("বন্ধ করুন", "Pause") : t("সক্রিয় করুন", "Activate")}
        </GhostButton>
        <button
          onClick={() => setConfirmDeleteOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-500/20 dark:text-red-300"
        >
          <Trash2 className="h-3 w-3" /> {t("মুছুন", "Delete")}
        </button>
        <GhostButton onClick={() => setConfirmApplyOpen(true)}>
          <Server className="h-3 w-3" /> {t("স্কিমা apply", "Apply schema")}
        </GhostButton>
      </div>
      {applyResult && (
        <div
          className={`hairline mt-2 rounded-2xl p-2.5 text-[11px] ${
            applyResult.ok
              ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300"
          }`}
        >
          {applyResult.ok ? (
            t("✓ Schema সফলভাবে apply হয়েছে", "✓ Schema applied successfully")
          ) : (
            <>
              <b>{t("ব্যর্থ:", "Failed:")}</b> {applyResult.error ?? "unknown"}
              {applyResult.needsBootstrap && (
                <div className="mt-1">
                  {t(
                    "প্রথমে target Supabase-এ Bootstrap SQL চালান (উপরের বাটন)।",
                    "Run the Bootstrap SQL in the target Supabase project first (button above).",
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
      <AConfirm
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => void doDelete()}
        title={t("এই shard মুছবেন?", "Delete this shard?")}
        message={t("শার্ডটি তালিকা থেকে মুছে ফেলা হবে।", "This shard configuration will be removed.")}
        confirmLabel={t("মুছুন", "Delete")}
        danger
        busy={busy}
      />
      <AConfirm
        open={confirmApplyOpen}
        onClose={() => setConfirmApplyOpen(false)}
        onConfirm={() => void doApplySchema()}
        title={t("স্কিমা apply করবেন?", "Apply full schema?")}
        message={t(
          "সম্পূর্ণ schema এই shard-এ apply করবেন?",
          "Apply the full schema to this shard?",
        )}
        confirmLabel={t("Apply করুন", "Apply schema")}
        busy={busy}
      />
    </div>
  );
}

function BootstrapDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLang();
  const getBundle = useServerFn(getSchemaBundleInfo);
  const q = useQuery({
    queryKey: ["schema_bundle_info"],
    queryFn: () => getBundle(),
    retry: false,
  });
  const sql = q.data?.bootstrapSql ?? "";
  // BUG-8: q.error থাকলে সৎ এরর দেখাও — "লোড হচ্ছে…" চিরতরে নয়।
  // (লাইভ Supabase ছাড়া এই SQL আসে না; সেটাই সৎভাবে জানানো হয়।)
  const loadError = q.error ? (q.error as Error)?.message ?? String(q.error) : null;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!sql) return;
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };
  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="glass-panel relative w-full max-w-2xl overflow-hidden">
        <div className="hairline flex items-center justify-between border-b border-white/40 p-4 dark:border-white/10">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {t("এক-বার সেটআপ", "One-time setup")}
            </div>
            <div className="text-base font-bold">
              {t(
                "Bootstrap SQL — নতুন Supabase-এ paste করুন",
                "Bootstrap SQL — paste into new Supabase",
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-full bg-white/60 dark:bg-white/10"
          >
            ✕
          </button>
        </div>
        <div className="max-h-[70vh] space-y-3 overflow-y-auto p-4">
          <ol className="list-decimal space-y-1.5 pl-4 text-[12.5px] text-muted-foreground">
            <li>
              {t(
                "নতুন Supabase project খুলুন → SQL Editor।",
                "Open the new Supabase project → SQL Editor.",
              )}
            </li>
            <li>{t("নিচের SQL paste করে Run করুন।", "Paste the SQL below and click Run.")}</li>
            <li>
              {t(
                "তারপর এই admin-এ shard যোগ করে 'Apply schema' চাপুন।",
                "Then add the shard here and click 'Apply schema'.",
              )}
            </li>
          </ol>
          {loadError ? (
            <div
              role="alert"
              className="hairline flex items-start gap-2 rounded-2xl bg-red-50 p-3 text-[12.5px] text-red-800 dark:bg-red-500/10 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {t(
                  "Bootstrap SQL লোড করা যায়নি — লাইভ Supabase লাগবে।",
                  "Could not load the Bootstrap SQL — a live Supabase connection is required.",
                )}
                <span className="mt-1 block font-mono text-[11px] opacity-80">{loadError}</span>
              </span>
            </div>
          ) : null}
          <pre className="hairline max-h-[40vh] overflow-auto rounded-2xl bg-black/90 p-3 font-mono text-[10.5px] leading-relaxed text-emerald-200">
            {sql ||
              (q.isLoading
                ? t("লোড হচ্ছে…", "Loading…")
                : t(
                    "SQL পাওয়া যায়নি — লাইভ Supabase লাগবে।",
                    "No SQL available — a live Supabase connection is required.",
                  ))}
          </pre>
          <InkButton onClick={copy} disabled={!sql}>
            <CheckCircle2 className="h-3.5 w-3.5" />{" "}
            {copied ? t("কপি হয়েছে!", "Copied!") : t("SQL কপি করুন", "Copy SQL")}
          </InkButton>
        </div>
      </div>
    </div>
  );
}

function AddShardDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useLang();
  const test = useServerFn(testShardConnection);
  const add = useServerFn(addShard);
  const [form, setForm] = useState({
    name: "",
    supabase_url: "",
    anon_key: "",
    service_key: "",
    max_rows: 45000,
    priority: 100,
    is_primary: false,
  });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doTest = async () => {
    if (!form.supabase_url || !form.service_key) return;
    setTesting(true);
    setTestResult(null);
    try {
      const r = await test({ data: { url: form.supabase_url, service_key: form.service_key } });
      setTestResult({ ok: r.ok, message: r.message });
    } catch (e: any) {
      setTestResult({ ok: false, message: e?.message });
    } finally {
      setTesting(false);
    }
  };

  const doSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await add({ data: form });
      onDone();
      onClose();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="glass-panel relative w-full max-w-lg overflow-hidden">
        <div className="hairline flex items-center justify-between border-b border-white/40 p-4 dark:border-white/10">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {t("নতুন", "New")}
            </div>
            <div className="text-base font-bold">{t("Shard যোগ করুন", "Add database shard")}</div>
          </div>
          <button
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-full bg-white/60 dark:bg-white/10"
          >
            ✕
          </button>
        </div>
        <div className="max-h-[70vh] space-y-3 overflow-y-auto p-4">
          <Field
            label={t("নাম", "Name")}
            value={form.name}
            onChange={(v) => setForm({ ...form, name: v })}
            placeholder="e.g. Overflow #1"
          />
          <Field
            label={t("Supabase URL", "Supabase URL")}
            value={form.supabase_url}
            onChange={(v) => setForm({ ...form, supabase_url: v })}
            placeholder="https://xxx.supabase.co"
          />
          <Field
            label={t("Anon / Publishable key", "Anon / Publishable key")}
            value={form.anon_key}
            onChange={(v) => setForm({ ...form, anon_key: v })}
            placeholder="eyJhbGciOi..."
            monospace
          />
          <Field
            label={t("Service role key", "Service role key")}
            value={form.service_key}
            onChange={(v) => setForm({ ...form, service_key: v })}
            placeholder="eyJhbGciOi..."
            monospace
            password
          />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label={t("সর্বাধিক rows", "Max rows")}
              value={String(form.max_rows)}
              onChange={(v) => setForm({ ...form, max_rows: parseInt(v) || 0 })}
              type="number"
            />
            <Field
              label={t("অগ্রাধিকার", "Priority (lower first)")}
              value={String(form.priority)}
              onChange={(v) => setForm({ ...form, priority: parseInt(v) || 0 })}
              type="number"
            />
          </div>
          <label className="hairline flex items-center gap-2 rounded-2xl bg-white/60 px-3 py-2.5 text-[13px] dark:bg-white/5">
            <input
              type="checkbox"
              checked={form.is_primary}
              onChange={(e) => setForm({ ...form, is_primary: e.target.checked })}
            />
            {t("এটাকে প্রাইমারি করুন", "Mark as primary")}
          </label>

          {testResult && (
            <div
              className={`hairline flex items-start gap-2 rounded-2xl p-3 text-xs ${
                testResult.ok
                  ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
                  : "bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300"
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4" />
              )}
              <span>{testResult.ok ? t("সংযোগ সফল!", "Connection OK!") : testResult.message}</span>
            </div>
          )}
          {error && (
            <div className="hairline flex items-start gap-2 rounded-2xl bg-red-50 p-3 text-xs text-red-800 dark:bg-red-500/10 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4" /> <span>{error}</span>
            </div>
          )}

          <div className="hairline rounded-2xl bg-amber-50/80 p-3 text-[11px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
            <b>{t("সাবধানতা:", "Note:")}</b>{" "}
            {t(
              "Service role key সংবেদনশীল। শুধু admin ভূমিকা এটা দেখতে পাবে; ক্লায়েন্ট ব্রাউজারে কখনো পাঠানো হবে না।",
              "Service role keys are sensitive. Only admins can view them; they never reach the browser bundle.",
            )}
          </div>
        </div>
        <div className="hairline flex items-center justify-end gap-2 border-t border-white/40 p-3 dark:border-white/10">
          <GhostButton onClick={doTest}>
            {testing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3 w-3" />
            )}
            {t("যাচাই করুন", "Test connection")}
          </GhostButton>
          <InkButton onClick={doSave}>
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            {t("যোগ করুন", "Add shard")}
          </InkButton>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  monospace,
  password,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  monospace?: boolean;
  password?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      <div className="mb-1 text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className="relative">
        <input
          type={password && !show ? "password" : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`hairline w-full rounded-2xl bg-white/80 px-3.5 py-2.5 text-[13px] outline-none placeholder:text-muted-foreground dark:bg-white/10 ${monospace ? "font-mono text-[11.5px]" : ""}`}
        />
        {password && (
          <button
            type="button"
            onClick={() => setShow(!show)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-2 py-1 text-[10px] font-semibold text-muted-foreground hover:text-foreground"
          >
            {show ? "hide" : "show"}
          </button>
        )}
      </div>
    </label>
  );
}
