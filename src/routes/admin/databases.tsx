import { createFileRoute } from "@tanstack/react-router";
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
  CloudUpload,
  CloudDownload,
  Copy,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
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
  getPrimarySupabaseStatus,
  savePrimarySupabaseConfig,
  syncAllDataToSupabase,
  pullAllDataFromSupabase,
  setupPrimarySupabaseSchema,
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
  const list = useServerFn(listShards);
  const active = useServerFn(getActiveWriteShard);
  const getFlag = useServerFn(getShardRoutingFlag);
  const setFlag = useServerFn(setShardRoutingFlag);
  const getBundle = useServerFn(getSchemaBundleInfo);
  const getPrimaryStatus = useServerFn(getPrimarySupabaseStatus);

  const primaryQ = useQuery({
    queryKey: ["primary_supabase_status"],
    queryFn: () => getPrimaryStatus({ data: { checkLive: false } }),
    enabled: isAdmin,
  });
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
  const [primarySqlOpen, setPrimarySqlOpen] = useState(false);
  const [flipping, setFlipping] = useState(false);

  const refresh = () => {
    primaryQ.refetch();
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
        bn="Supabase ও ডাটাবেস"
        en="Supabase & Databases"
        description={t(
          "আপনার নিজস্ব Supabase project এখানে যুক্ত করুন — প্রোডাক্ট, অর্ডার, ইউজার, AI সেটিংস ও মেইনটেন্যান্স ছবি সব Supabase-এ সেভ থাকবে।",
          "Connect your own Supabase project here — products, orders, customers, AI settings, and maintenance photos all persist to Supabase.",
        )}
        actions={
          <>
            <GhostButton onClick={refresh}>
              <RefreshCw
                className={`h-3.5 w-3.5 ${shardsQ.isFetching || primaryQ.isFetching ? "animate-spin" : ""}`}
              />
              {t("রিফ্রেশ", "Refresh")}
            </GhostButton>
            <GhostButton onClick={() => setPrimarySqlOpen(true)} data-testid="primary-supabase-sql-btn">
              <Terminal className="h-3.5 w-3.5" /> {t("১-ক্লিক সেটআপ SQL", "Setup SQL")}
            </GhostButton>
            <InkButton onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> {t("অতিরিক্ত Shard", "Add shard")}
            </InkButton>
          </>
        }
      />

      <PrimarySupabaseCard
        status={primaryQ.data}
        loading={primaryQ.isLoading}
        onOpenSql={() => setPrimarySqlOpen(true)}
        onChanged={refresh}
      />

      <GlassCard>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {t("অটো রাউটিং (মাল্টি-শার্ড)", "Auto shard routing")}
            </div>
            <div className="mt-0.5 text-sm font-bold">
              {routingOn
                ? t(
                    "চালু — নতুন writes shard পূর্ণ হলে next-এ যাবে",
                    "ON — new writes overflow to the next shard automatically",
                  )
                : t(
                    "বন্ধ — সব writes primary Supabase-এ যাচ্ছে",
                    "OFF — every write stays on the primary Supabase database",
                  )}
            </div>
            {bundleInfo && (
              <div className="mt-1 text-[11px] text-muted-foreground">
                {t("স্কিমা বান্ডল", "Schema bundle")}: {bundleInfo.count} files ·{" "}
                {(bundleInfo.bytes / 1024).toFixed(1)} KB
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <GhostButton onClick={() => setBootstrapOpen(true)}>
              <Server className="h-3.5 w-3.5" /> {t("Shard Bootstrap SQL", "Shard Bootstrap SQL")}
            </GhostButton>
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
                {activeShard?.name ?? primaryQ.data?.config?.name ?? t("লোকাল স্টোর", "Local Store")}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {activeShard
                  ? `${activeShard.usage_percent}% ${t("ব্যবহৃত", "used")}`
                  : primaryQ.data?.connected
                    ? t("Supabase সিঙ্ক সক্রিয়", "Supabase sync active")
                    : t("Supabase এখনো যুক্ত হয়নি", "No Supabase connected yet")}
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
                "উপরের Primary Supabase ফর্মে আপনার Supabase URL ও Service Role Key দিন, অথবা অতিরিক্ত shard যোগ করুন।",
                "Enter your Supabase URL & Service Role Key in the Primary Supabase form above, or add an overflow shard.",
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
      {primarySqlOpen && (
        <PrimarySetupSqlDialog
          sql={primaryQ.data?.setupSql ?? ""}
          onClose={() => setPrimarySqlOpen(false)}
        />
      )}
    </>
  );
}

function PrimarySupabaseCard({
  status,
  loading,
  onOpenSql,
  onChanged,
}: {
  status: any;
  loading: boolean;
  onOpenSql: () => void;
  onChanged: () => void;
}) {
  const { t } = useLang();
  const testConn = useServerFn(testShardConnection);
  const savePrimary = useServerFn(savePrimarySupabaseConfig);
  const pushAll = useServerFn(syncAllDataToSupabase);
  const pullAll = useServerFn(pullAllDataFromSupabase);
  const setupSchema = useServerFn(setupPrimarySupabaseSchema);

  const [name, setName] = useState("Primary Supabase");
  const [url, setUrl] = useState("");
  const [anonKey, setAnonKey] = useState("");
  const [serviceKey, setServiceKey] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
    kvReady?: boolean;
    bucketReady?: boolean;
  } | null>(null);

  useEffect(() => {
    if (status?.config) {
      setName(status.config.name || "Primary Supabase");
      setUrl(status.config.url || "");
      setAnonKey(status.config.anonKey || "");
    }
  }, [status?.config?.url, status?.config?.name, status?.config?.anonKey]);

  const connected = Boolean(status?.connected);
  const syncMeta = status?.syncMeta;

  const doTest = async () => {
    if (!url.trim() || !serviceKey.trim()) {
      setFeedback({
        ok: false,
        message: t(
          "যাচাই করতে Supabase URL এবং Service Role Key দুটোই দিন।",
          "Enter both Supabase URL and Service Role Key to test.",
        ),
      });
      return;
    }
    setBusyAction("test");
    setFeedback(null);
    try {
      const res = await testConn({
        data: { url: url.trim(), service_key: serviceKey.trim() },
      });
      setFeedback({
        ok: res.ok,
        message: res.ok
          ? res.kvTableReady
            ? t("সংযোগ সফল! smfta_kv_store টেবিল প্রস্তুত আছে।", "Connected! smfta_kv_store table is ready.")
            : t(
                "সংযোগ সফল — এবার '১-ক্লিক সেটআপ SQL' একবার Supabase SQL Editor-এ চালান।",
                "Connected — run the one-time Setup SQL in your Supabase SQL Editor next.",
              )
          : res.message || t("সংযোগ ব্যর্থ হয়েছে", "Connection failed"),
        kvReady: res.kvTableReady,
        bucketReady: res.storageBucketReady,
      });
    } catch (e: any) {
      setFeedback({ ok: false, message: e?.message ?? String(e) });
    } finally {
      setBusyAction(null);
    }
  };

  const doSave = async () => {
    if (!url.trim()) {
      setFeedback({
        ok: false,
        message: t("Supabase URL লিখুন (https://xxxx.supabase.co)", "Enter your Supabase URL (https://xxxx.supabase.co)"),
      });
      return;
    }
    setBusyAction("save");
    setFeedback(null);
    try {
      const res = await savePrimary({
        data: {
          name: name.trim() || "Primary Supabase",
          supabase_url: url.trim(),
          anon_key: anonKey.trim(),
          service_key: serviceKey.trim(),
        },
      });
      setServiceKey("");
      const syncedMsg = res.syncResult?.ok
        ? t(
            `যুক্ত হয়েছে এবং ${res.syncResult.syncedTables}টি টেবিল Supabase-এ সিঙ্ক হয়েছে!`,
            `Connected and synced ${res.syncResult.syncedTables} tables to Supabase!`,
          )
        : t(
            "Supabase যুক্ত হয়েছে! প্রথমবার ডাটা সিঙ্ক করতে '১-ক্লিক সেটআপ SQL' রান করে 'Push All Data' চাপুন।",
            "Supabase connected! Run the one-time Setup SQL in Supabase, then click 'Push All Data'.",
          );
      setFeedback({
        ok: true,
        message: syncedMsg,
        kvReady: res.health?.kvTableReady,
        bucketReady: res.health?.storageBucketReady,
      });
      toast.success(syncedMsg);
      onChanged();
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      setFeedback({ ok: false, message: msg });
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const doPush = async () => {
    setBusyAction("push");
    setFeedback(null);
    try {
      const res = await pushAll();
      if (!res.ok) {
        setFeedback({
          ok: false,
          message: res.error || t("সিঙ্ক ব্যর্থ হয়েছে — Setup SQL চালানো হয়েছে কি না দেখুন।", "Push failed — make sure Setup SQL was run in Supabase."),
        });
        toast.error(res.error || "Push failed");
      } else {
        const msg = t(
          `সফল! ${res.syncedTables}টি টেবিল (${res.totalRows} রো) আপনার Supabase-এ সেভ হয়েছে।`,
          `Done! Synced ${res.syncedTables} tables (${res.totalRows} rows) to Supabase.`,
        );
        setFeedback({ ok: true, message: msg, kvReady: true });
        toast.success(msg);
        onChanged();
      }
    } catch (e: any) {
      setFeedback({ ok: false, message: e?.message ?? String(e) });
    } finally {
      setBusyAction(null);
    }
  };

  const doPull = async () => {
    setBusyAction("pull");
    setFeedback(null);
    try {
      const res = await pullAll();
      if (!res.ok) {
        setFeedback({ ok: false, message: res.error || "Pull failed" });
        toast.error(res.error || "Pull failed");
      } else {
        const msg = t(
          `Supabase থেকে ${res.tableCount}টি টেবিল লোড হয়েছে।`,
          `Loaded ${res.tableCount} tables from Supabase.`,
        );
        setFeedback({ ok: true, message: msg, kvReady: true });
        toast.success(msg);
        onChanged();
      }
    } catch (e: any) {
      setFeedback({ ok: false, message: e?.message ?? String(e) });
    } finally {
      setBusyAction(null);
    }
  };

  const doAutoSetup = async () => {
    setBusyAction("setup");
    setFeedback(null);
    try {
      const res = await setupSchema();
      if (res.ok) {
        const msg = t(
          "টেবিল ও মেইনটেন্যান্স বাকেট তৈরি হয়ে সব ডাটা Supabase-এ সিঙ্ক হয়েছে!",
          "Tables & maintenance bucket created and all data synced to Supabase!",
        );
        setFeedback({ ok: true, message: msg, kvReady: true, bucketReady: true });
        toast.success(msg);
        onChanged();
      } else {
        setFeedback({
          ok: false,
          message:
            res.error ||
            t(
              "স্বয়ংক্রিয় সেটআপের জন্য একবার '১-ক্লিক সেটআপ SQL' কপি করে Supabase SQL Editor-এ Run করুন।",
              "Paste the one-time Setup SQL in your Supabase SQL Editor and click Run.",
            ),
        });
        if (res.needsManualSql) onOpenSql();
      }
    } catch (e: any) {
      setFeedback({ ok: false, message: e?.message ?? String(e) });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <GlassCard
      bn="প্রাইমারি Supabase ডাটাবেস (সব ডাটা এখানে সেভ হবে)"
      en="Primary Supabase Database (All App Data)"
    >
      <div className="space-y-4" data-testid="primary-supabase-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="primary-supabase-status-badge"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                connected
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${connected ? "bg-emerald-500" : "bg-amber-500"}`}
              />
              {loading
                ? t("যাচাই হচ্ছে…", "Checking…")
                : connected
                  ? t("Supabase যুক্ত আছে", "Connected to Supabase")
                  : t("লোকাল স্টোরেজ মোড — Supabase যুক্ত করুন", "Local Preview Mode — Connect Supabase")}
            </span>
            {status?.config?.source === "env" && (
              <span className="rounded-full bg-blue-500/10 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                Vercel / Server Env
              </span>
            )}
            {status?.config?.keyFingerprint && (
              <span className="font-mono text-[11px] text-muted-foreground">
                Key: {status.config.keyFingerprint}
              </span>
            )}
          </div>
          {syncMeta?.lastSyncAt && (
            <div className="text-[11px] text-muted-foreground">
              {t("সর্বশেষ সিঙ্ক", "Last sync")}: {new Date(syncMeta.lastSyncAt).toLocaleString()} (
              {syncMeta.lastSyncedTables} {t("টেবিল", "tables")})
            </div>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label={t("প্রোজেক্টের নাম", "Project Name")}
            value={name}
            onChange={setName}
            placeholder="SMFTA Primary Supabase"
            testId="primary-supabase-name"
          />
          <Field
            label={t("Supabase Project URL", "Supabase Project URL")}
            value={url}
            onChange={setUrl}
            placeholder="https://your-project.supabase.co"
            monospace
            testId="primary-supabase-url"
          />
          <Field
            label={t("Anon / Publishable Key (ঐচ্ছিক)", "Anon / Publishable Key (optional)")}
            value={anonKey}
            onChange={setAnonKey}
            placeholder="eyJhbGciOi... বা sb_publishable_..."
            monospace
            testId="primary-supabase-anon"
          />
          <Field
            label={t("Service Role / Secret Key (সার্ভারে এনক্রিপ্টেড থাকবে)", "Service Role / Secret Key (encrypted on server)")}
            value={serviceKey}
            onChange={setServiceKey}
            placeholder={
              status?.config?.keyFingerprint
                ? `${t("সংরক্ষিত", "Saved")}: ${status.config.keyFingerprint} (${t("বদলাতে নতুন দিন", "leave blank to keep")})`
                : "eyJhbGciOi... বা sb_secret_..."
            }
            monospace
            password
            testId="primary-supabase-service-key"
          />
        </div>

        {feedback && (
          <div
            role="status"
            data-testid="primary-supabase-feedback"
            className={`hairline flex items-start gap-2 rounded-2xl p-3 text-xs ${
              feedback.ok
                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300"
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <div className="space-y-1">
              <div className="font-medium">{feedback.message}</div>
              {(feedback.kvReady !== undefined || feedback.bucketReady !== undefined) && (
                <div className="flex flex-wrap gap-2 text-[11px] opacity-90">
                  {feedback.kvReady !== undefined && (
                    <span>
                      smfta_kv_store: {feedback.kvReady ? "✓ Ready" : "✕ Setup SQL needed"}
                    </span>
                  )}
                  {feedback.bucketReady !== undefined && (
                    <span>
                      maintenance-images: {feedback.bucketReady ? "✓ Ready" : "Auto-creates on upload"}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <InkButton
            onClick={doSave}
            disabled={busyAction !== null}
            data-testid="primary-supabase-save-btn"
          >
            {busyAction === "save" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            {t("সেভ ও Supabase যুক্ত করুন", "Save & Connect Supabase")}
          </InkButton>

          <GhostButton
            onClick={doTest}
            disabled={busyAction !== null}
            data-testid="primary-supabase-test-btn"
          >
            {busyAction === "test" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            {t("সংযোগ যাচাই", "Test Connection")}
          </GhostButton>

          <GhostButton onClick={onOpenSql}>
            <Terminal className="h-3.5 w-3.5" />
            {t("১-ক্লিক সেটআপ SQL দেখুন", "View 1-Click Setup SQL")}
          </GhostButton>

          {connected && (
            <>
              <GhostButton
                onClick={doPush}
                disabled={busyAction !== null}
                data-testid="primary-supabase-push-btn"
              >
                {busyAction === "push" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="h-3.5 w-3.5" />
                )}
                {t("সব ডাটা Supabase-এ পাঠান", "Push All Data")}
              </GhostButton>
              <GhostButton
                onClick={doPull}
                disabled={busyAction !== null}
                data-testid="primary-supabase-pull-btn"
              >
                {busyAction === "pull" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CloudDownload className="h-3.5 w-3.5" />
                )}
                {t("Supabase থেকে আনুন", "Pull From Supabase")}
              </GhostButton>
              <GhostButton onClick={doAutoSetup} disabled={busyAction !== null}>
                {busyAction === "setup" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Server className="h-3.5 w-3.5" />
                )}
                {t("অটো টেবিল সেটআপ", "Auto-Setup Tables")}
              </GhostButton>
            </>
          )}
        </div>

        <div className="hairline rounded-2xl bg-black/[0.03] p-3 text-[11.5px] leading-relaxed text-muted-foreground dark:bg-white/[0.04]">
          <p className="font-semibold text-foreground">
            {t("কিভাবে Supabase + Vercel চালু করবেন (মাত্র ৩ ধাপ):", "How Supabase + Vercel works (3 quick steps):")}
          </p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-4">
            <li>
              {t(
                "আপনার Supabase Dashboard → SQL Editor খুলে উপরের '১-ক্লিক সেটআপ SQL' একবার Run করুন।",
                "Open Supabase Dashboard → SQL Editor and run the '1-Click Setup SQL' once.",
              )}
            </li>
            <li>
              {t(
                "এখানে Supabase URL ও Service Role Key বসিয়ে 'সেভ ও Supabase যুক্ত করুন' চাপুন — আপনার সব ডাটা সাথে সাথে সিঙ্ক হয়ে যাবে।",
                "Paste your Supabase URL & Service Role Key here and click 'Save & Connect Supabase' — all data syncs immediately.",
              )}
            </li>
            <li>
              {t(
                "Vercel-এ ডিপ্লয় করার সময় Environment Variables-এ SUPABASE_URL এবং SUPABASE_SERVICE_ROLE_KEY বসালে Vercel-ও সরাসরি আপনার Supabase ব্যবহার করবে। Google Sign-In-এর জন্য Firebase Auth স্বাভাবিকভাবেই চালু থাকবে।",
                "When deploying to Vercel, add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel Environment Variables so cold starts hydrate directly from Supabase. Firebase Auth stays active for Google Sign-In.",
              )}
            </li>
          </ol>
        </div>
      </div>
    </GlassCard>
  );
}

function PrimarySetupSqlDialog({ sql, onClose }: { sql: string; onClose: () => void }) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!sql) return;
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
      toast.success(t("SQL কপি হয়েছে!", "SQL copied!"));
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center p-4"
      data-testid="primary-setup-sql-modal"
    >
      <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={onClose} />
      <div className="glass-panel relative w-full max-w-2xl overflow-hidden">
        <div className="hairline flex items-center justify-between border-b border-white/40 p-4 dark:border-white/10">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {t("একবার রান করলেই হবে", "One-Time Supabase Setup")}
            </div>
            <div className="text-base font-bold">
              {t(
                "SMFTA Primary Supabase SQL — Supabase SQL Editor-এ Run করুন",
                "SMFTA Primary Supabase SQL — Run in Supabase SQL Editor",
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="grid h-8 w-8 place-items-center rounded-full bg-white/60 dark:bg-white/10"
          >
            ✕
          </button>
        </div>
        <div className="max-h-[72vh] space-y-3 overflow-y-auto p-4">
          <p className="text-xs text-muted-foreground">
            {t(
              "এই SQL আপনার Supabase-এ সুরক্ষিত smfta_kv_store টেবিল (শুধু server-side key অ্যাক্সেস) এবং মেইনটেন্যান্স ছবির জন্য maintenance-images বাকেট তৈরি করবে।",
              "This SQL creates the locked-down smfta_kv_store table (server-side service_role only) and the maintenance-images public bucket for system update banners.",
            )}
          </p>
          <pre
            data-testid="primary-setup-sql-code"
            className="hairline max-h-[42vh] overflow-auto rounded-2xl bg-black/90 p-3 font-mono text-[10.5px] leading-relaxed text-emerald-200"
          >
            {sql || t("SQL লোড হচ্ছে…", "Loading SQL…")}
          </pre>
          <div className="flex items-center justify-end gap-2">
            <GhostButton onClick={onClose}>{t("বন্ধ করুন", "Close")}</GhostButton>
            <InkButton onClick={copy} disabled={!sql}>
              <Copy className="h-3.5 w-3.5" />
              {copied ? t("কপি হয়েছে!", "Copied!") : t("SQL কপি করুন", "Copy SQL")}
            </InkButton>
          </div>
        </div>
      </div>
    </div>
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
            {shard.service_key_fingerprint ? ` · Key ${shard.service_key_fingerprint}` : ""}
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
                  "Bootstrap SQL লোড করা যায়নি।",
                  "Could not load the Bootstrap SQL.",
                )}
                <span className="mt-1 block font-mono text-[11px] opacity-80">{loadError}</span>
              </span>
            </div>
          ) : null}
          <pre className="hairline max-h-[40vh] overflow-auto rounded-2xl bg-black/90 p-3 font-mono text-[10.5px] leading-relaxed text-emerald-200">
            {sql ||
              (q.isLoading
                ? t("লোড হচ্ছে…", "Loading…")
                : t("SQL পাওয়া যায়নি।", "No SQL available."))}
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
            <b>{t("নিরাপত্তা:", "Security:")}</b>{" "}
            {t(
              "Service role key সার্ভারে এনক্রিপ্টেড অবস্থায় সংরক্ষিত থাকবে এবং ব্রাউজারে কখনো পাঠানো হবে না।",
              "Service role keys are encrypted on the server and are never sent back to the browser.",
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
  testId,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  monospace?: boolean;
  password?: boolean;
  testId?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      <div className="mb-1 text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className="relative">
        <input
          data-testid={testId}
          type={password && !show ? "password" : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-[13px] outline-none transition placeholder:text-muted-foreground focus:border-[#ED1C24]/60 focus:ring-2 focus:ring-[#ED1C24]/15 ${password ? "pr-14" : ""} ${monospace ? "font-mono text-[11.5px]" : ""}`}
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
