import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  KeyRound,
  Plus,
  Trash2,
  CheckCircle2,
  Power,
  RefreshCw,
  Loader2,
  Globe,
  XCircle,
  Circle,
  Pencil,
  Activity,
  ShieldCheck,
  Bot,
  Sparkles,
  AlertTriangle,
  Plug,
  Copy,
  Check,
} from "lucide-react";
import {
  ABadge,
  AButton,
  AConfirm,
  AField,
  AInput,
  AModal,
  APageHeader,
  APanel,
  ASelect,
  ASwitch,
  ATabs,
  ATabPanel,
  ATextarea,
} from "@/components/admin/controls";
import { useServerFn } from "@tanstack/react-start";
import { collection, deleteDoc, doc, getDocs, setDoc } from "firebase/firestore";
import { auth as firebaseAuth, db as firestoreDb } from "@/lib/firebase";
import {
  addAiKey,
  deleteAiKey,
  getAiPrompts,
  getEncryptedAiKeysForSync,
  listAiProviders,
  rediscoverAiKey,
  restoreAiKeysFromFirestore,
  saveAiPrompt,
  testAiKey,
  updateAiKey,
} from "@/lib/ai-discovery.functions";
import { testSiteAssistant, getAiChainStatus } from "@/lib/site-ai.functions";
import {
  deleteMcpServer,
  generateInboundMcpServerToken,
  getInboundMcpServerStatus,
  listMcpServers,
  revokeInboundMcpServerToken,
  saveMcpServer,
  testAndDiscoverMcpServer,
  toggleInboundMcpServer,
  toggleMcpServer,
  type PublicInboundMcpStatusRow,
  type PublicMcpServerRow,
} from "@/lib/mcp-admin.functions";

export const Route = createFileRoute("/admin/ai-settings")({
  head: () => ({ meta: [{ title: "AI Settings · SMFTA SHOP" }] }),
  component: AiSettingsPage,
});

type AiScope = "website" | "admin";
type ProviderId = "google" | "openai" | "anthropic" | "xai" | "groq" | "mistral" | "custom";

type KeyRow = {
  id: string;
  label: string;
  ai_scope: AiScope;
  provider_kind: ProviderId;
  api_key_masked: string;
  key_readable?: boolean;
  default_model: string | null;
  active_model: string | null;
  discovered_models: string[];
  base_url: string | null;
  is_active: boolean;
  priority: number;
  chain_status: string;
  cooldown_until: string | null;
  last_error: string | null;
  last_checked_at: string | null;
  last_ok_at: string | null;
  last_latency_ms: number | null;
};

const PROVIDER_SELECT_OPTIONS = [
  { value: "auto", label: "Auto-detect Provider from API key / Base URL" },
  { value: "google", label: "Google Gemini" },
  { value: "groq", label: "Groq AI" },
  { value: "mistral", label: "Mistral AI" },
  { value: "openai", label: "OpenAI (ChatGPT)" },
  { value: "anthropic", label: "Anthropic Claude" },
  { value: "xai", label: "xAI (Grok)" },
  { value: "custom", label: "Custom OpenAI-compatible" },
];

const EDIT_PROVIDER_OPTIONS = PROVIDER_SELECT_OPTIONS.filter((p) => p.value !== "auto");

const PIPELINE_STEPS = [
  { step: "detect", label: "Detecting" },
  { step: "connect", label: "Connecting" },
  { step: "discover", label: "Discovering" },
  { step: "test", label: "Testing" },
  { step: "result", label: "Result" },
] as const;

type PipelineStep = { step: string; label: string; ok: boolean; detail: string };

function PipelineView({ steps, running }: { steps: PipelineStep[]; running: boolean }) {
  if (!steps.length && !running) return null;
  return (
    <div className="space-y-1.5 rounded-xl border border-border bg-muted/40 p-3 text-[12px]">
      {PIPELINE_STEPS.map((s, i) => {
        const done = steps.find((x) => x.step === s.step);
        const failedBefore = steps.some((x) => !x.ok);
        const active = running && !done && !failedBefore && steps.length === i;
        return (
          <div key={s.step} className="flex items-start gap-2">
            <span className="mt-[2px]">
              {done ? (
                done.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-red-600" />
                )
              ) : active ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ED1C24]" />
              ) : (
                <Circle className="h-3.5 w-3.5 text-muted-foreground/50" />
              )}
            </span>
            <div className="min-w-0">
              <span className="font-semibold">
                {i + 1}. {s.label}
              </span>
              {done?.detail ? (
                <span className="ml-1.5 break-words text-muted-foreground">{done.detail}</span>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ConnectionStatusBadge({ row }: { row: KeyRow }) {
  if (row.key_readable === false) {
    return (
      <ABadge tone="warning" dot>
        Re-enter Key
      </ABadge>
    );
  }
  const status = row.chain_status || "unknown";
  if (status === "ok") {
    return (
      <ABadge tone="success" dot>
        Connected{row.last_latency_ms != null ? ` · ${row.last_latency_ms}ms` : ""}
      </ABadge>
    );
  }
  if (status === "rate_limited") {
    return (
      <ABadge tone="warning" dot>
        Rate Limited
      </ABadge>
    );
  }
  if (status === "no_credit") {
    return (
      <ABadge tone="danger" dot>
        No Credit
      </ABadge>
    );
  }
  if (status === "broken" || status === "error") {
    return (
      <ABadge tone="danger" dot>
        Disconnected
      </ABadge>
    );
  }
  return (
    <ABadge tone="neutral" dot>
      Untested
    </ABadge>
  );
}

type ProviderFormState = {
  label: string;
  api_key: string;
  base_url: string;
  model: string;
  provider: "auto" | ProviderId;
  priority: string;
};

const EMPTY_FORM: ProviderFormState = {
  label: "",
  api_key: "",
  base_url: "",
  model: "",
  provider: "auto",
  priority: "100",
};

function AiSettingsPage() {
  const [tab, setTab] = useState("website-keys");

  // Isolated state for Website AI vs Admin AI
  const [websiteRows, setWebsiteRows] = useState<KeyRow[]>([]);
  const [adminRows, setAdminRows] = useState<KeyRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [websiteChain, setWebsiteChain] = useState<any>(null);
  const [adminChain, setAdminChain] = useState<any>(null);

  const [websitePrompt, setWebsitePrompt] = useState("");
  const [adminPrompt, setAdminPrompt] = useState("");
  const [promptSaving, setPromptSaving] = useState<AiScope | null>(null);
  const [promptMsg, setPromptMsg] = useState<Record<AiScope, string>>({ website: "", admin: "" });

  const [formByScope, setFormByScope] = useState<Record<AiScope, ProviderFormState>>({
    website: { ...EMPTY_FORM },
    admin: { ...EMPTY_FORM },
  });
  const [msgByScope, setMsgByScope] = useState<Record<AiScope, string>>({ website: "", admin: "" });
  const [pipelineByScope, setPipelineByScope] = useState<Record<AiScope, PipelineStep[]>>({
    website: [],
    admin: [],
  });
  const [busyScope, setBusyScope] = useState<AiScope | null>(null);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [customModelDraft, setCustomModelDraft] = useState<Record<string, string>>({});

  // Edit & Delete modals
  const [editTarget, setEditTarget] = useState<KeyRow | null>(null);
  const [editForm, setEditForm] = useState({
    label: "",
    provider: "custom" as ProviderId,
    api_key: "",
    base_url: "",
    active_model: "",
    priority: "100",
    rescan: false,
  });
  const [editSaving, setEditSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<KeyRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Health check states per scope
  const [testingScope, setTestingScope] = useState<AiScope | null>(null);
  const [testResultByScope, setTestResultByScope] = useState<Record<AiScope, string>>({
    website: "",
    admin: "",
  });

  // Admin-Only MCP Servers state (Outbound + Inbound)
  const [mcpServers, setMcpServers] = useState<PublicMcpServerRow[]>([]);
  const [inboundMcp, setInboundMcp] = useState<PublicInboundMcpStatusRow | null>(null);
  const [inboundTokenOnce, setInboundTokenOnce] = useState<string | null>(null);
  const [inboundBusy, setInboundBusy] = useState(false);
  const [inboundMsg, setInboundMsg] = useState("");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [mcpForm, setMcpForm] = useState({
    name: "",
    url: "",
    auth_header_name: "Authorization",
    auth_token: "",
    notes: "",
  });
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpRowBusyId, setMcpRowBusyId] = useState<string | null>(null);
  const [mcpMsg, setMcpMsg] = useState("");

  // Server functions
  const listProvidersFn = useServerFn(listAiProviders);
  const addFn = useServerFn(addAiKey);
  const updateFn = useServerFn(updateAiKey);
  const deleteFn = useServerFn(deleteAiKey);
  const rediscoverFn = useServerFn(rediscoverAiKey);
  const testKeyFn = useServerFn(testAiKey);
  const getPromptsFn = useServerFn(getAiPrompts);
  const savePromptFn = useServerFn(saveAiPrompt);
  const runChainTestFn = useServerFn(testSiteAssistant);
  const loadChainFn = useServerFn(getAiChainStatus);
  const getEncryptedSyncFn = useServerFn(getEncryptedAiKeysForSync);
  const restoreFromFirestoreFn = useServerFn(restoreAiKeysFromFirestore);
  const listMcpFn = useServerFn(listMcpServers);
  const saveMcpFn = useServerFn(saveMcpServer);
  const discoverMcpFn = useServerFn(testAndDiscoverMcpServer);
  const toggleMcpFn = useServerFn(toggleMcpServer);
  const deleteMcpFn = useServerFn(deleteMcpServer);
  const getInboundMcpFn = useServerFn(getInboundMcpServerStatus);
  const genInboundMcpTokenFn = useServerFn(generateInboundMcpServerToken);
  const toggleInboundMcpFn = useServerFn(toggleInboundMcpServer);
  const revokeInboundMcpFn = useServerFn(revokeInboundMcpServerToken);

  const mirrorEncryptedRowToFirestore = useCallback(async (encryptedRow: Record<string, any> | null | undefined) => {
    if (!encryptedRow || !encryptedRow.id || !firebaseAuth.currentUser) return;
    const payload = { ...encryptedRow };
    delete payload.api_key_plain;
    try {
      await setDoc(doc(firestoreDb, "ai_api_keys", String(payload.id)), payload, { merge: true });
    } catch {
      // Non-fatal if admin logged in via email/password without Firebase Auth token
    }
  }, []);

  const deleteRowFromFirestoreMirror = useCallback(async (id: string) => {
    if (!id || !firebaseAuth.currentUser) return;
    try {
      await deleteDoc(doc(firestoreDb, "ai_api_keys", String(id)));
    } catch {
      // Non-fatal
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      // Two-way encrypted sync with Cloud Firestore when Firebase Admin Auth is active
      if (firebaseAuth.currentUser) {
        try {
          const [snap, localEncrypted] = await Promise.all([
            getDocs(collection(firestoreDb, "ai_api_keys")),
            getEncryptedSyncFn().catch(() => [] as Record<string, any>[]),
          ]);
          const remoteRows = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) }))
            .filter(
              (r) =>
                typeof (r.api_key_encrypted || r.api_key) === "string" &&
                String(r.api_key_encrypted || r.api_key).startsWith("enc:v1:"),
            );
          const localIds = new Set((localEncrypted ?? []).map((r) => String(r.id)));
          const missingLocally = remoteRows.filter((r) => !localIds.has(String(r.id)));
          if (missingLocally.length > 0) {
            await restoreFromFirestoreFn({ data: { rows: missingLocally as any } }).catch(() => {});
          }
          const remoteIds = new Set(remoteRows.map((r) => String(r.id)));
          for (const loc of localEncrypted ?? []) {
            if (!remoteIds.has(String(loc.id))) {
              void mirrorEncryptedRowToFirestore(loc);
            }
          }
        } catch {
          // Non-fatal: continue loading directly from server DB
        }
      }

      const [webList, admList, webCh, admCh, prompts, mcpList, inboundStatus] = await Promise.all([
        listProvidersFn({ data: { scope: "website" } }),
        listProvidersFn({ data: { scope: "admin" } }),
        loadChainFn({ data: { scope: "website" } }).catch(() => null),
        loadChainFn({ data: { scope: "admin" } }).catch(() => null),
        getPromptsFn().catch(() => ({ websitePrompt: "", adminPrompt: "" })),
        listMcpFn().catch(() => [] as PublicMcpServerRow[]),
        getInboundMcpFn().catch(() => null),
      ]);
      setWebsiteRows((webList ?? []) as KeyRow[]);
      setAdminRows((admList ?? []) as KeyRow[]);
      setWebsiteChain(webCh);
      setAdminChain(admCh);
      setWebsitePrompt(prompts?.websitePrompt ?? "");
      setAdminPrompt(prompts?.adminPrompt ?? "");
      setMcpServers((mcpList ?? []) as PublicMcpServerRow[]);
      setInboundMcp(inboundStatus);
    } catch (e: any) {
      const errMsg = e?.message ?? "Failed to load AI settings";
      setMsgByScope((prev) => ({ ...prev, website: errMsg, admin: errMsg }));
    } finally {
      setLoading(false);
    }
  }, [
    getEncryptedSyncFn,
    getInboundMcpFn,
    getPromptsFn,
    listMcpFn,
    listProvidersFn,
    loadChainFn,
    mirrorEncryptedRowToFirestore,
    restoreFromFirestoreFn,
  ]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const refreshScope = async (scope: AiScope) => {
    const [list, ch] = await Promise.all([
      listProvidersFn({ data: { scope } }),
      loadChainFn({ data: { scope } }).catch(() => null),
    ]);
    if (scope === "website") {
      setWebsiteRows((list ?? []) as KeyRow[]);
      setWebsiteChain(ch);
    } else {
      setAdminRows((list ?? []) as KeyRow[]);
      setAdminChain(ch);
    }
  };

  const handleAdd = async (scope: AiScope) => {
    const form = formByScope[scope];
    if (!form.label.trim() || !form.api_key.trim()) {
      setMsgByScope((p) => ({ ...p, [scope]: "Name এবং API key অবশ্যই দিতে হবে।" }));
      return;
    }
    if (form.provider === "custom" && !form.base_url.trim()) {
      setMsgByScope((p) => ({
        ...p,
        [scope]: "Custom provider-এর জন্য একটি valid HTTPS Base URL দাও (যেমন https://api.example.com/v1)।",
      }));
      return;
    }

    setBusyScope(scope);
    setPipelineByScope((p) => ({ ...p, [scope]: [] }));
    setMsgByScope((p) => ({ ...p, [scope]: "Running 5-step live scan & verification…" }));
    try {
      const priorityNum = Number(form.priority);
      const res: any = await addFn({
        data: {
          scope,
          label: form.label.trim(),
          api_key: form.api_key.trim(),
          base_url: form.base_url.trim() || undefined,
          model: form.model.trim() || undefined,
          provider: form.provider === "auto" ? undefined : form.provider,
          priority: Number.isFinite(priorityNum) && priorityNum >= 1 ? Math.round(priorityNum) : 100,
        },
      });
      setPipelineByScope((p) => ({ ...p, [scope]: res.steps ?? [] }));
      if (res.key) {
        if (scope === "website") {
          setWebsiteRows((prev) => [res.key as KeyRow, ...prev.filter((r) => r.id !== res.key.id)]);
        } else {
          setAdminRows((prev) => [res.key as KeyRow, ...prev.filter((r) => r.id !== res.key.id)]);
        }
      }
      if (res.encryptedRow) {
        void mirrorEncryptedRowToFirestore(res.encryptedRow);
      }
      if (res.ok) {
        setFormByScope((p) => ({ ...p, [scope]: { ...EMPTY_FORM } }));
        setMsgByScope((p) => ({
          ...p,
          [scope]: `Saved & Verified — ${res.verifiedModel} (${res.providerLabel})${
            res.latencyMs != null ? ` · ${res.latencyMs}ms` : ""
          }`,
        }));
      } else {
        setFormByScope((p) => ({ ...p, [scope]: { ...EMPTY_FORM } }));
        setMsgByScope((p) => ({
          ...p,
          [scope]: `Saved permanently (status: ${res.key?.chain_status ?? "untested"}) — ${res.reason ?? "Verification failed"}`,
        }));
      }
      await refreshScope(scope);
    } catch (e: any) {
      setMsgByScope((p) => ({ ...p, [scope]: `Error: ${e?.message ?? String(e)}` }));
    } finally {
      setBusyScope(null);
    }
  };

  const handleScan = async (row: KeyRow) => {
    const scope = row.ai_scope;
    setRowBusyId(row.id);
    setBusyScope(scope);
    setPipelineByScope((p) => ({ ...p, [scope]: [] }));
    setMsgByScope((p) => ({ ...p, [scope]: `Scanning "${row.label}"…` }));
    try {
      const res: any = await rediscoverFn({ data: { id: row.id } });
      setPipelineByScope((p) => ({ ...p, [scope]: res.steps ?? [] }));
      setMsgByScope((p) => ({
        ...p,
        [scope]: res.ok
          ? `Scan passed — ${res.verifiedModel} · ${res.models.length} models${
              res.latencyMs != null ? ` · ${res.latencyMs}ms` : ""
            }`
          : `Scan failed — ${res.reason ?? "Could not verify provider"}`,
      }));
      await refreshScope(scope);
    } catch (e: any) {
      setMsgByScope((p) => ({ ...p, [scope]: `Scan error: ${e?.message ?? String(e)}` }));
    } finally {
      setRowBusyId(null);
      setBusyScope(null);
    }
  };

  const handleTest = async (row: KeyRow) => {
    const scope = row.ai_scope;
    setRowBusyId(row.id);
    setMsgByScope((p) => ({ ...p, [scope]: `Testing connection for "${row.label}"…` }));
    try {
      const res: any = await testKeyFn({ data: { id: row.id } });
      setMsgByScope((p) => ({
        ...p,
        [scope]: res.ok
          ? `Connected — ${row.label} (${res.model}) responded in ${res.latencyMs}ms`
          : `Connection failed (${row.label}): ${res.error ?? "Unknown error"}`,
      }));
      await refreshScope(scope);
    } catch (e: any) {
      setMsgByScope((p) => ({ ...p, [scope]: `Test error: ${e?.message ?? String(e)}` }));
    } finally {
      setRowBusyId(null);
    }
  };

  const handleToggle = async (row: KeyRow) => {
    setRowBusyId(row.id);
    try {
      await updateFn({ data: { id: row.id, is_active: !row.is_active } });
      await refreshScope(row.ai_scope);
    } catch (e: any) {
      setMsgByScope((p) => ({ ...p, [row.ai_scope]: `Update failed: ${e?.message ?? String(e)}` }));
    } finally {
      setRowBusyId(null);
    }
  };

  const handleSelectModel = async (row: KeyRow, model: string) => {
    if (!model.trim()) return;
    setRowBusyId(row.id);
    try {
      await updateFn({ data: { id: row.id, active_model: model.trim() } });
      setMsgByScope((p) => ({
        ...p,
        [row.ai_scope]: `Active model for "${row.label}" updated to ${model.trim()}.`,
      }));
      await refreshScope(row.ai_scope);
    } catch (e: any) {
      setMsgByScope((p) => ({ ...p, [row.ai_scope]: `Model update failed: ${e?.message ?? String(e)}` }));
    } finally {
      setRowBusyId(null);
    }
  };

  const handleMakeFirst = async (row: KeyRow) => {
    const list = row.ai_scope === "admin" ? adminRows : websiteRows;
    const min = Math.min(...list.map((r) => Number(r.priority ?? 100)), 100);
    setRowBusyId(row.id);
    try {
      await updateFn({ data: { id: row.id, priority: Math.max(1, min - 1), is_active: true } });
      await refreshScope(row.ai_scope);
      setMsgByScope((p) => ({
        ...p,
        [row.ai_scope]: `"${row.label}" moved to top priority in the ${row.ai_scope === "admin" ? "Admin AI" : "Website AI"} chain.`,
      }));
    } catch (e: any) {
      setMsgByScope((p) => ({ ...p, [row.ai_scope]: `Priority update failed: ${e?.message ?? String(e)}` }));
    } finally {
      setRowBusyId(null);
    }
  };

  const openEdit = (row: KeyRow) => {
    setEditTarget(row);
    setEditForm({
      label: row.label,
      provider: row.provider_kind,
      api_key: "",
      base_url: row.base_url ?? "",
      active_model: row.active_model ?? row.default_model ?? "",
      priority: String(row.priority ?? 100),
      rescan: false,
    });
  };

  const handleSaveEdit = async () => {
    if (!editTarget) return;
    if (!editForm.label.trim()) return;
    setEditSaving(true);
    try {
      const priorityNum = Number(editForm.priority);
      const res: any = await updateFn({
        data: {
          id: editTarget.id,
          label: editForm.label.trim(),
          provider: editForm.provider,
          api_key: editForm.api_key.trim() ? editForm.api_key.trim() : undefined,
          base_url: editForm.base_url.trim() ? editForm.base_url.trim() : null,
          active_model: editForm.active_model.trim() ? editForm.active_model.trim() : null,
          priority: Number.isFinite(priorityNum) && priorityNum >= 1 ? Math.round(priorityNum) : 100,
          rescan: editForm.rescan,
        },
      });
      const scope = editTarget.ai_scope;
      if (res.encryptedRow) {
        void mirrorEncryptedRowToFirestore(res.encryptedRow);
      }
      if (res.scan?.steps) {
        setPipelineByScope((p) => ({ ...p, [scope]: res.scan.steps }));
      }
      setMsgByScope((p) => ({
        ...p,
        [scope]: editForm.rescan
          ? res.ok
            ? `Saved & verified "${editForm.label.trim()}"`
            : `Saved but scan failed: ${res.scan?.reason ?? "Check URL / API key"}`
          : `Provider "${editForm.label.trim()}" updated.`,
      }));
      setEditTarget(null);
      await refreshScope(scope);
    } catch (e: any) {
      setMsgByScope((p) => ({
        ...p,
        [editTarget.ai_scope]: `Edit failed: ${e?.message ?? String(e)}`,
      }));
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const scope = deleteTarget.ai_scope;
    const label = deleteTarget.label;
    const targetId = deleteTarget.id;
    try {
      await deleteFn({ data: { id: targetId } });
      void deleteRowFromFirestoreMirror(targetId);
      setDeleteTarget(null);
      setMsgByScope((p) => ({ ...p, [scope]: `Deleted provider "${label}".` }));
      await refreshScope(scope);
    } catch (e: any) {
      setMsgByScope((p) => ({ ...p, [scope]: `Delete failed: ${e?.message ?? String(e)}` }));
    } finally {
      setDeleting(false);
    }
  };

  const handleSavePrompt = async (scope: AiScope) => {
    setPromptSaving(scope);
    setPromptMsg((p) => ({ ...p, [scope]: "" }));
    try {
      await savePromptFn({
        data: { scope, prompt: scope === "admin" ? adminPrompt : websitePrompt },
      });
      setPromptMsg((p) => ({
        ...p,
        [scope]: `${scope === "admin" ? "Admin AI" : "Website AI"} instructions saved (server-only, private).`,
      }));
    } catch (e: any) {
      setPromptMsg((p) => ({ ...p, [scope]: e?.message ?? "Save failed" }));
    } finally {
      setPromptSaving(null);
    }
  };

  const handleChainTest = async (scope: AiScope) => {
    setTestingScope(scope);
    setTestResultByScope((p) => ({ ...p, [scope]: "" }));
    try {
      const res: any = await runChainTestFn({ data: { scope } });
      setTestResultByScope((p) => ({
        ...p,
        [scope]: res.ok
          ? `Connected — ${res.label ?? res.provider} · ${res.model} (${res.source})${
              res.errors?.length ? `\nSkipped:\n• ${res.errors.join("\n• ")}` : ""
            }`
          : `No working provider found in ${scope === "admin" ? "Admin AI" : "Website AI"} chain:\n• ${(res.errors ?? ["No active keys configured"]).join("\n• ")}`,
      }));
      await refreshScope(scope);
    } catch (e: any) {
      setTestResultByScope((p) => ({ ...p, [scope]: `Test failed: ${e?.message ?? String(e)}` }));
    } finally {
      setTestingScope(null);
    }
  };

  const renderProviderSection = (scope: AiScope) => {
    const rows = scope === "admin" ? adminRows : websiteRows;
    const chain = scope === "admin" ? adminChain : websiteChain;
    const form = formByScope[scope];
    const msg = msgByScope[scope];
    const pipeline = pipelineByScope[scope];
    const isBusy = busyScope === scope;
    const isAdminScope = scope === "admin";

    return (
      <div className="space-y-4">
        <div
          className={`flex items-start gap-3 rounded-xl border p-3.5 text-[12px] ${
            isAdminScope
              ? "border-violet-500/30 bg-violet-500/5 text-violet-950 dark:text-violet-200"
              : "border-sky-500/30 bg-sky-500/5 text-sky-950 dark:text-sky-200"
          }`}
        >
          {isAdminScope ? (
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
          ) : (
            <Globe className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
          )}
          <div className="space-y-0.5">
            <div className="font-semibold">
              {isAdminScope
                ? "Isolated Admin AI System (Admin Panel Only)"
                : "Isolated Website AI System (Public Storefront Only)"}
            </div>
            <p className="text-muted-foreground">
              {isAdminScope
                ? "এই Provider-গুলো শুধুমাত্র Admin Panel AI (Product, Category, Order, User, Settings ও Provider Scan/Test)-এর জন্য ব্যবহৃত হবে। Admin AI কখনো Website AI-এর configuration বা provider পরিবর্তন করতে পারবে না।"
                : "এই Provider-গুলো শুধুমাত্র সাধারণ Visitor-দের Storefront Customer Support AI-এর জন্য ব্যবহৃত হবে। Admin AI-এর সাথে এর কোনো shared key বা fallback chain নেই।"}
            </p>
          </div>
        </div>

        <APanel
          title={isAdminScope ? "Add Admin AI Provider" : "Add Website AI Provider"}
          subtitle="Supports Google Gemini, OpenAI, Anthropic, Groq, Mistral, xAI, and any public HTTPS Custom OpenAI-compatible API"
        >
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <AField label="Provider Name" required>
                <AInput
                  value={form.label}
                  onChange={(e) =>
                    setFormByScope((p) => ({ ...p, [scope]: { ...p[scope], label: e.target.value } }))
                  }
                  placeholder={isAdminScope ? "e.g. Admin OpenRouter / Custom LLM" : "e.g. Storefront Gemini / Groq"}
                />
              </AField>
              <AField label="Provider Type">
                <ASelect
                  value={form.provider}
                  onChange={(v) =>
                    setFormByScope((p) => ({
                      ...p,
                      [scope]: { ...p[scope], provider: v as any },
                    }))
                  }
                  options={PROVIDER_SELECT_OPTIONS}
                />
              </AField>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <AField label="API Key" required>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <AInput
                    type="password"
                    value={form.api_key}
                    onChange={(e) =>
                      setFormByScope((p) => ({
                        ...p,
                        [scope]: { ...p[scope], api_key: e.target.value },
                      }))
                    }
                    placeholder="AIza… / sk-… / sk-ant-… / gsk_… / sk-or-…"
                    autoComplete="off"
                    className="pl-9"
                  />
                </div>
              </AField>
              <AField
                label="Base URL (required for Custom)"
                hint="Example: https://openrouter.ai/api/v1 or https://api.together.xyz/v1"
              >
                <AInput
                  value={form.base_url}
                  onChange={(e) =>
                    setFormByScope((p) => ({
                      ...p,
                      [scope]: { ...p[scope], base_url: e.target.value },
                    }))
                  }
                  placeholder="https://api.example.com/v1"
                />
              </AField>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <AField
                label="Preferred Model ID (optional)"
                hint="Useful for custom providers that do not expose a /models listing endpoint."
              >
                <AInput
                  value={form.model}
                  onChange={(e) =>
                    setFormByScope((p) => ({
                      ...p,
                      [scope]: { ...p[scope], model: e.target.value },
                    }))
                  }
                  placeholder="e.g. gpt-4o-mini, deepseek-chat, llama-3.3-70b"
                />
              </AField>
              <AField label="Priority (lower runs first)" hint="Default: 100">
                <AInput
                  type="number"
                  min={1}
                  max={999}
                  value={form.priority}
                  onChange={(e) =>
                    setFormByScope((p) => ({
                      ...p,
                      [scope]: { ...p[scope], priority: e.target.value },
                    }))
                  }
                />
              </AField>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <AButton onClick={() => void handleAdd(scope)} disabled={isBusy}>
                {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Add & Scan Provider
              </AButton>
              {msg && <span className="text-[12px] text-muted-foreground">{msg}</span>}
            </div>
            <PipelineView steps={pipeline} running={isBusy} />
          </div>
        </APanel>

        <APanel
          title={isAdminScope ? "Saved Admin AI Providers" : "Saved Website AI Providers"}
          subtitle={
            isAdminScope
              ? "Active Admin AI providers form an isolated fallback chain for the Admin Assistant"
              : "Active Website AI providers form an isolated fallback chain for public storefront chat"
          }
        >
          {loading ? (
            <div className="text-sm text-muted-foreground">Loading providers…</div>
          ) : rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              No {isAdminScope ? "Admin AI" : "Website AI"} providers saved yet. Add a provider above to scan and connect it.
            </div>
          ) : (
            <div className="space-y-3">
              {rows.map((r) => {
                const isRowBusy = rowBusyId === r.id;
                const isInUse = chain?.inUse && chain.inUse.rowId === r.id;
                return (
                  <div
                    key={r.id}
                    className="space-y-3 rounded-xl border border-border bg-muted/30 p-4 text-[12px]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold">{r.label}</span>
                          <ABadge tone={r.provider_kind === "custom" ? "violet" : "info"}>
                            {r.provider_kind}
                          </ABadge>
                          <ConnectionStatusBadge row={r} />
                          {isInUse && <ABadge tone="primary">In Use</ABadge>}
                        </div>
                        <div className="break-all text-[11px] text-muted-foreground">
                          Key: <code>{r.api_key_masked || "—"}</code>
                          {r.base_url ? (
                            <>
                              {" · "}URL: <code>{r.base_url}</code>
                            </>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          Active model: <b>{r.active_model ?? r.default_model ?? "—"}</b>
                          {` · ${r.discovered_models.length} discovered · priority #${r.priority}`}
                          {r.last_checked_at
                            ? ` · checked ${new Date(r.last_checked_at).toLocaleTimeString()}`
                            : ""}
                        </div>
                        {r.last_error ? (
                          <div className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span className="break-words">{r.last_error}</span>
                          </div>
                        ) : null}
                      </div>
                      <ASwitch
                        checked={r.is_active}
                        onChange={() => void handleToggle(r)}
                        disabled={isRowBusy}
                        label={r.is_active ? "Active" : "Off"}
                      />
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      {r.discovered_models.length > 0 && (
                        <AField label="Discovered Model">
                          <ASelect
                            value={r.active_model ?? r.default_model ?? ""}
                            onChange={(v) => void handleSelectModel(r, v)}
                            disabled={isRowBusy}
                            options={r.discovered_models.map((m) => ({ value: m, label: m }))}
                          />
                        </AField>
                      )}
                      <AField label="Custom Model Override">
                        <div className="flex gap-2">
                          <AInput
                            value={customModelDraft[r.id] ?? r.active_model ?? ""}
                            onChange={(e) =>
                              setCustomModelDraft((d) => ({ ...d, [r.id]: e.target.value }))
                            }
                            placeholder="Exact model ID"
                            className="h-9 text-xs"
                          />
                          <AButton
                            variant="outline"
                            size="sm"
                            disabled={isRowBusy}
                            onClick={() =>
                              void handleSelectModel(
                                r,
                                customModelDraft[r.id] ?? r.active_model ?? "",
                              )
                            }
                          >
                            Apply
                          </AButton>
                        </div>
                      </AField>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <AButton
                        variant="outline"
                        size="sm"
                        onClick={() => void handleScan(r)}
                        disabled={isRowBusy || isBusy}
                      >
                        {isRowBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}{" "}
                        Scan Models
                      </AButton>
                      <AButton
                        variant="outline"
                        size="sm"
                        onClick={() => void handleTest(r)}
                        disabled={isRowBusy}
                      >
                        <Activity className="h-3.5 w-3.5" /> Test Connection
                      </AButton>
                      <AButton
                        variant="outline"
                        size="sm"
                        onClick={() => openEdit(r)}
                        disabled={isRowBusy}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </AButton>
                      <AButton
                        variant={isInUse ? "subtle" : "outline"}
                        size="sm"
                        onClick={() => void handleMakeFirst(r)}
                        disabled={isRowBusy}
                      >
                        <Globe className="h-3.5 w-3.5" /> {isInUse ? "Primary" : "Prefer First"}
                      </AButton>
                      <AButton
                        variant="outline"
                        size="sm"
                        onClick={() => void handleToggle(r)}
                        disabled={isRowBusy}
                      >
                        {r.is_active ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <Power className="h-3.5 w-3.5" />
                        )}{" "}
                        {r.is_active ? "Active" : "Off"}
                      </AButton>
                      <AButton
                        variant="danger"
                        size="sm"
                        onClick={() => setDeleteTarget(r)}
                        disabled={isRowBusy}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </AButton>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </APanel>
      </div>
    );
  };

  const renderSettingsSection = (scope: AiScope) => {
    const isAdminScope = scope === "admin";
    const chain = isAdminScope ? adminChain : websiteChain;
    const promptVal = isAdminScope ? adminPrompt : websitePrompt;
    const setPromptVal = isAdminScope ? setAdminPrompt : setWebsitePrompt;
    const isTesting = testingScope === scope;
    const testResult = testResultByScope[scope];

    return (
      <APanel
        title={isAdminScope ? "Admin AI Configuration & Health" : "Website AI Configuration & Health"}
        subtitle={
          isAdminScope
            ? "Dedicated AI engine for Admin Panel tasks — isolated from storefront customer chat"
            : "Dedicated AI engine for public storefront customer support — read-only tools only"
        }
      >
        <div className="space-y-4 text-[12px]">
          <p className="text-muted-foreground">
            {isAdminScope ? (
              <>
                Admin AI uses its own isolated fallback chain from the <b>Admin AI Providers</b> tab (or
                optional server env vars <code className="rounded bg-muted px-1">ADMIN_AI_PROVIDER</code>,{" "}
                <code className="rounded bg-muted px-1">ADMIN_AI_API_KEY</code>,{" "}
                <code className="rounded bg-muted px-1">ADMIN_AI_MODEL</code>,{" "}
                <code className="rounded bg-muted px-1">ADMIN_AI_BASE_URL</code>). Risky or destructive
                admin actions always require explicit confirmation, and Website AI settings/providers are
                strictly protected from Admin AI mutations.
              </>
            ) : (
              <>
                Website AI uses its own isolated fallback chain from the <b>Website AI Providers</b> tab
                (or optional server env vars <code className="rounded bg-muted px-1">AI_PROVIDER</code>,{" "}
                <code className="rounded bg-muted px-1">AI_API_KEY</code>,{" "}
                <code className="rounded bg-muted px-1">AI_MODEL</code>,{" "}
                <code className="rounded bg-muted px-1">AI_BASE_URL</code>). It only exposes read-only
                shopping and support tools to visitors.
              </>
            )}
          </p>

          {chain ? (
            <div className="rounded-xl border border-border bg-muted/35 p-3.5">
              <div className="mb-2 font-semibold">
                {isAdminScope ? "Admin AI Fallback Chain" : "Website AI Fallback Chain"}
              </div>
              <div className="mb-2">
                {chain.inUse ? (
                  <ABadge tone="success" dot>
                    Active: {chain.inUse.label} · {chain.inUse.model}
                  </ABadge>
                ) : (
                  <ABadge tone="danger" dot>
                    No connected provider in this chain
                  </ABadge>
                )}
              </div>
              {(chain.pool ?? []).length > 0 ? (
                <ol className="space-y-1 text-[11px] text-muted-foreground">
                  {(chain.pool ?? []).map((p: any, i: number) => (
                    <li key={`${p.rowId ?? p.label}-${i}`}>
                      {i + 1}. <b>{p.label}</b> · {p.provider} · {p.model ?? "—"}
                      {chain.inUse && p.rowId === chain.inUse.rowId && p.model === chain.inUse.model
                        ? " · in use"
                        : ""}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  No active providers configured for this scope.
                </p>
              )}
            </div>
          ) : null}

          <AField
            label={
              isAdminScope
                ? "Admin AI Extra Instructions (Private, Server-Only)"
                : "Website AI Extra Instructions (Private, Server-Only)"
            }
            hint="Stored privately on the server and never exposed in public HTML, JS, or /api/db responses."
          >
            <ATextarea
              rows={5}
              value={promptVal}
              onChange={(e) => setPromptVal(e.target.value)}
              placeholder={
                isAdminScope
                  ? "e.g. Always summarize order totals in BDT, double-check product slugs before creating items…"
                  : "e.g. Always mention 24/7 support hours, reply warmly in Bengali or English…"
              }
            />
          </AField>

          <div className="flex flex-wrap items-center gap-3">
            <AButton onClick={() => void handleSavePrompt(scope)} disabled={promptSaving === scope}>
              {promptSaving === scope ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save
              Instructions
            </AButton>
            {promptMsg[scope] ? (
              <span className="text-[12px] text-muted-foreground">{promptMsg[scope]}</span>
            ) : null}
          </div>

          <div className="rounded-xl border border-border bg-muted/35 p-3.5">
            <div className="mb-2 font-semibold">Live Chain Health Check</div>
            <AButton variant="secondary" onClick={() => void handleChainTest(scope)} disabled={isTesting}>
              {isTesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}{" "}
              Test {isAdminScope ? "Admin AI" : "Website AI"} Chain
            </AButton>
            {testResult ? (
              <div className="mt-2 whitespace-pre-wrap text-[12px] text-muted-foreground">
                {testResult}
              </div>
            ) : null}
          </div>
        </div>
      </APanel>
    );
  };

  const handleAddMcp = async () => {
    const name = mcpForm.name.trim();
    const url = mcpForm.url.trim();
    if (!name || !url) {
      setMcpMsg("MCP সার্ভারের নাম এবং HTTPS Endpoint URL দিন।");
      return;
    }
    setMcpBusy(true);
    setMcpMsg("");
    try {
      const res = await saveMcpFn({
        data: {
          name,
          url,
          auth_header_name: mcpForm.auth_header_name.trim() || "Authorization",
          auth_token: mcpForm.auth_token.trim() || undefined,
          notes: mcpForm.notes.trim() || undefined,
          auto_discover: true,
        },
      });
      if (!res.ok) {
        setMcpMsg(res.error || "MCP সার্ভার সংরক্ষণ করা যায়নি।");
        return;
      }
      setMcpForm({
        name: "",
        url: "",
        auth_header_name: "Authorization",
        auth_token: "",
        notes: "",
      });
      const updated = await listMcpFn().catch(() => [] as PublicMcpServerRow[]);
      setMcpServers(updated);
      setMcpMsg(
        res.server.status === "connected"
          ? `"${res.server.name}" সংযুক্ত হয়েছে — ${res.server.discovered_tools.length}টি টুল Admin AI-তে সক্রিয়!`
          : `"${res.server.name}" সংরক্ষিত হয়েছে (স্ট্যাটাস: ${res.server.last_error || "সংযোগ পরীক্ষা ব্যর্থ"})।`,
      );
    } catch (err: any) {
      setMcpMsg(err?.message || "MCP সার্ভার যোগ করতে সমস্যা হয়েছে।");
    } finally {
      setMcpBusy(false);
    }
  };

  const handleDiscoverMcp = async (id: string) => {
    setMcpRowBusyId(id);
    setMcpMsg("");
    try {
      const res = await discoverMcpFn({ data: { id } });
      const updated = await listMcpFn().catch(() => [] as PublicMcpServerRow[]);
      setMcpServers(updated);
      setMcpMsg(
        res.ok
          ? `"${res.server?.name}" থেকে ${res.server?.discovered_tools.length ?? 0}টি টুল আবিষ্কৃত হয়েছে।`
          : res.error || "MCP টুল আবিষ্কার ব্যর্থ হয়েছে।",
      );
    } finally {
      setMcpRowBusyId(null);
    }
  };

  const handleToggleMcp = async (row: PublicMcpServerRow) => {
    setMcpRowBusyId(row.id);
    try {
      await toggleMcpFn({ data: { id: row.id, is_active: !row.is_active } });
      const updated = await listMcpFn().catch(() => [] as PublicMcpServerRow[]);
      setMcpServers(updated);
    } finally {
      setMcpRowBusyId(null);
    }
  };

  const handleDeleteMcp = async (id: string) => {
    setMcpRowBusyId(id);
    try {
      await deleteMcpFn({ data: { id } });
      const updated = await listMcpFn().catch(() => [] as PublicMcpServerRow[]);
      setMcpServers(updated);
    } finally {
      setMcpRowBusyId(null);
    }
  };

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedField(key);
    setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleGenerateInboundToken = async () => {
    setInboundBusy(true);
    setInboundMsg("");
    try {
      const res = await genInboundMcpTokenFn();
      if (res?.ok) {
        setInboundMcp(res.status);
        setInboundTokenOnce(res.token);
        setInboundMsg("নতুন MCP সিক্রেট টোকেন তৈরি হয়েছে — এটি নিরাপদে কপি করে রাখুন (একবারই দেখাবে)।");
      }
    } catch (err: any) {
      setInboundMsg(err?.message || "টোকেন তৈরি করতে সমস্যা হয়েছে।");
    } finally {
      setInboundBusy(false);
    }
  };

  const handleToggleInboundMcp = async (enabled: boolean) => {
    setInboundBusy(true);
    setInboundMsg("");
    try {
      const res = await toggleInboundMcpFn({ data: { enabled } });
      if (res?.ok) {
        setInboundMcp(res.status);
        setInboundMsg(enabled ? "External Admin MCP Server চালু করা হয়েছে।" : "External Admin MCP Server বন্ধ করা হয়েছে।");
      }
    } catch (err: any) {
      setInboundMsg(err?.message || "স্ট্যাটাস পরিবর্তন করা যায়নি।");
    } finally {
      setInboundBusy(false);
    }
  };

  const handleRevokeInboundToken = async () => {
    setInboundBusy(true);
    setInboundMsg("");
    try {
      const res = await revokeInboundMcpFn();
      if (res?.ok) {
        setInboundMcp(res.status);
        setInboundTokenOnce(null);
        setInboundMsg("পুরোনো MCP টোকেন বাতিল (Revoke) করা হয়েছে।");
      }
    } catch (err: any) {
      setInboundMsg(err?.message || "টোকেন বাতিল করা যায়নি।");
    } finally {
      setInboundBusy(false);
    }
  };

  const renderMcpSection = () => {
    const mcpEndpointUrl =
      typeof window !== "undefined" ? `${window.location.origin}/api/mcp` : "https://your-domain.vercel.app/api/mcp";
    const sampleToken = inboundTokenOnce || "<YOUR_SMFTA_MCP_TOKEN>";
    const mcpConfigJson = JSON.stringify(
      {
        mcpServers: {
          "smfta-shop-admin": {
            url: mcpEndpointUrl,
            headers: {
              Authorization: `Bearer ${sampleToken}`,
            },
          },
        },
      },
      null,
      2,
    );

    return (
    <div className="space-y-5" data-testid="admin-mcp-panel">
      <APanel
        title="External AI → SMFTA SHOP Full-Power Admin MCP Server (Inbound)"
        subtitle="বাইরের যেকোনো AI (যেমন Gemini CLI, Claude Desktop, Cursor বা কাস্টম MCP ক্লায়েন্ট) এই সিকিউর MCP Endpoint ও Bearer Token দিয়ে সম্পূর্ণ অ্যাডমিন প্যানেল কন্ট্রোল করতে পারবে — প্রোডাক্ট/ছবি তৈরি ও আপলোড, অর্ডার, ওয়ালেট অ্যাপ্রুভ, কুপন, ব্যানার, মেইনটেন্যান্স, Supabase সিঙ্ক এবং ওয়েবসাইট/অ্যাডমিনের যেকোনো এরর স্ক্যান ও অটো-ফিক্স!"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">Inbound Admin MCP Endpoint</span>
                <ABadge tone={inboundMcp?.enabled ? "success" : "neutral"} dot>
                  {inboundMcp?.enabled ? "Active" : "Disabled"}
                </ABadge>
                <ABadge tone="info">{inboundMcp?.tool_count ?? 52} Full Admin Tools</ABadge>
              </div>
              <div className="break-all font-mono text-[11.5px] text-muted-foreground">
                {mcpEndpointUrl}
              </div>
              {inboundMcp?.has_token && (
                <div className="text-[11px] text-muted-foreground">
                  Active Token: <code>{inboundMcp.token_prefix}</code>
                  {inboundMcp.request_count > 0 ? ` · ${inboundMcp.request_count} calls` : ""}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ASwitch
                checked={Boolean(inboundMcp?.enabled)}
                onChange={(checked) => void handleToggleInboundMcp(checked)}
                disabled={inboundBusy || !inboundMcp?.has_token}
                label={inboundMcp?.enabled ? "On" : "Off"}
              />
              <AButton
                variant="outline"
                size="sm"
                onClick={() => copyText("url", mcpEndpointUrl)}
              >
                {copiedField === "url" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                Copy URL
              </AButton>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <AButton
              onClick={() => void handleGenerateInboundToken()}
              disabled={inboundBusy}
              data-testid="inbound-mcp-generate-btn"
            >
              {inboundBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
              {inboundMcp?.has_token ? "Regenerate MCP Secret Token" : "Generate MCP Secret Token"}
            </AButton>
            {inboundMcp?.has_token && (
              <AButton
                variant="outline"
                onClick={() => void handleRevokeInboundToken()}
                disabled={inboundBusy}
                data-testid="inbound-mcp-revoke-btn"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Revoke Token
              </AButton>
            )}
            {inboundMsg ? <span className="text-[12px] text-muted-foreground">{inboundMsg}</span> : null}
          </div>

          {inboundTokenOnce && (
            <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  নতুন MCP Bearer Token (নিরাপদে সেভ করুন — পেজ রিলোড করলে আর দেখাবে না)
                </span>
                <AButton
                  size="sm"
                  variant="outline"
                  onClick={() => copyText("token", inboundTokenOnce)}
                >
                  {copiedField === "token" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy Token
                </AButton>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-background/80 p-2.5 font-mono text-[11.5px] select-all">
                {inboundTokenOnce}
              </pre>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground">
                Gemini / Claude / Cursor MCP Client Config (JSON)
              </span>
              <AButton
                size="sm"
                variant="outline"
                onClick={() => copyText("json", mcpConfigJson)}
              >
                {copiedField === "json" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                Copy JSON
              </AButton>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-border bg-muted/40 p-3 font-mono text-[11px] leading-relaxed text-foreground">
              {mcpConfigJson}
            </pre>
          </div>
        </div>
      </APanel>

      <APanel
        title="Connect Outbound External MCP Server (Admin AI → External App)"
        subtitle="অন্য অ্যাপ, সার্ভিস বা অটোমেশন সার্ভারকে Model Context Protocol (Streamable HTTP JSON-RPC 2.0) দিয়ে শুধু Admin AI-এর সাথে যুক্ত করুন। Public Website AI এগুলোতে কখনো অ্যাক্সেস পায় না।"
      >
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <AField label="Server Name" required>
              <AInput
                value={mcpForm.name}
                onChange={(e) => setMcpForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Store Automation MCP / External App"
                data-testid="mcp-name-input"
              />
            </AField>
            <AField label="MCP Endpoint URL (HTTPS only)" required>
              <AInput
                value={mcpForm.url}
                onChange={(e) => setMcpForm((p) => ({ ...p, url: e.target.value }))}
                placeholder="https://mcp.example.com/mcp"
                data-testid="mcp-url-input"
              />
            </AField>
            <AField label="Auth Header Name" hint="Default: Authorization">
              <AInput
                value={mcpForm.auth_header_name}
                onChange={(e) => setMcpForm((p) => ({ ...p, auth_header_name: e.target.value }))}
                placeholder="Authorization or X-API-Key"
              />
            </AField>
            <AField label="Bearer Token / API Secret (Optional)" hint="Encrypted at rest on server">
              <AInput
                type="password"
                value={mcpForm.auth_token}
                onChange={(e) => setMcpForm((p) => ({ ...p, auth_token: e.target.value }))}
                placeholder="Secret token (stored encrypted)"
                autoComplete="off"
              />
            </AField>
          </div>
          <AField label="Notes (Optional)">
            <AInput
              value={mcpForm.notes}
              onChange={(e) => setMcpForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="এই MCP সার্ভার কোন অ্যাপ বা কাজের জন্য যুক্ত করা হয়েছে..."
            />
          </AField>
          <div className="flex flex-wrap items-center gap-3">
            <AButton onClick={() => void handleAddMcp()} disabled={mcpBusy} data-testid="mcp-add-btn">
              {mcpBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plug className="h-3.5 w-3.5" />}
              Connect & Discover Tools
            </AButton>
            {mcpMsg ? <span className="text-[12px] text-muted-foreground">{mcpMsg}</span> : null}
          </div>
        </div>
      </APanel>

      <APanel
        title="Connected Admin MCP Servers"
        subtitle="সক্রিয় MCP সার্ভারগুলোর আবিষ্কৃত টুলগুলো স্বয়ংক্রিয়ভাবে Admin AI Pro চ্যাটে যুক্ত হয়ে যায়।"
      >
        {mcpServers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
            এখনো কোনো MCP সার্ভার সংযুক্ত করা হয়নি। উপরে আপনার HTTPS MCP Endpoint যোগ করলে Admin AI সরাসরি সেই অ্যাপের টুলগুলো ব্যবহার করতে পারবে।
          </div>
        ) : (
          <div className="space-y-3">
            {mcpServers.map((s) => {
              const rowBusy = mcpRowBusyId === s.id;
              return (
                <div
                  key={s.id}
                  className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-4 text-[12px]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{s.name}</span>
                        <ABadge
                          tone={
                            s.status === "connected"
                              ? "success"
                              : s.status === "error"
                                ? "danger"
                                : "neutral"
                          }
                          dot
                        >
                          {s.status === "connected"
                            ? `Connected${s.last_latency_ms != null ? ` · ${s.last_latency_ms}ms` : ""}`
                            : s.status === "error"
                              ? "Error"
                              : "Untested"}
                        </ABadge>
                        <ABadge tone="info">{s.discovered_tools.length} tools</ABadge>
                      </div>
                      <div className="break-all text-[11px] text-muted-foreground">
                        URL: <code>{s.url}</code>
                        {s.auth_token_masked ? (
                          <>
                            {" · "}
                            {s.auth_header_name}: <code>{s.auth_token_masked}</code>
                          </>
                        ) : null}
                      </div>
                      {s.notes ? (
                        <div className="text-[11px] text-muted-foreground">{s.notes}</div>
                      ) : null}
                      {s.last_error ? (
                        <div className="mt-1 flex items-start gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span className="break-words">{s.last_error}</span>
                        </div>
                      ) : null}
                      {s.discovered_tools.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {s.discovered_tools.slice(0, 12).map((t) => (
                            <span
                              key={t.name}
                              title={t.description || t.name}
                              className="rounded-md border border-border bg-background px-2 py-0.5 font-mono text-[10.5px] text-foreground"
                            >
                              {t.name}
                            </span>
                          ))}
                          {s.discovered_tools.length > 12 ? (
                            <span className="text-[10.5px] text-muted-foreground">
                              +{s.discovered_tools.length - 12} more
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    <ASwitch
                      checked={s.is_active}
                      onChange={() => void handleToggleMcp(s)}
                      disabled={rowBusy}
                      label={s.is_active ? "Active" : "Off"}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AButton
                      variant="outline"
                      size="sm"
                      onClick={() => void handleDiscoverMcp(s.id)}
                      disabled={rowBusy}
                    >
                      {rowBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}{" "}
                      Test & Discover Tools
                    </AButton>
                    <AButton
                      variant="danger"
                      size="sm"
                      onClick={() => void handleDeleteMcp(s.id)}
                      disabled={rowBusy}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </AButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </APanel>
    </div>
    );
  };

  return (
    <>
      <APageHeader
        crumbs={[{ label: "Admin" }, { label: "AI Settings" }]}
        title="AI Systems & Provider Management"
        description="Website AI (storefront visitors) এবং Admin AI (admin operations + MCP) সম্পূর্ণ আলাদাভাবে কনফিগার, স্ক্যান ও টেস্ট করুন।"
      />

      <ATabs
        value={tab}
        onChange={setTab}
        tabs={[
          {
            value: "website-keys",
            label: "Website AI Providers",
            icon: <Globe className="h-3.5 w-3.5" />,
            count: websiteRows.length,
          },
          {
            value: "admin-keys",
            label: "Admin AI Providers",
            icon: <ShieldCheck className="h-3.5 w-3.5" />,
            count: adminRows.length,
          },
          {
            value: "admin-mcp",
            label: "MCP Servers (Admin AI)",
            icon: <Plug className="h-3.5 w-3.5" />,
            count: mcpServers.length,
          },
          {
            value: "website-settings",
            label: "Website AI Settings",
            icon: <Bot className="h-3.5 w-3.5" />,
          },
          {
            value: "admin-settings",
            label: "Admin AI Settings",
            icon: <Sparkles className="h-3.5 w-3.5" />,
          },
        ]}
      >
        <ATabPanel value="website-keys">{renderProviderSection("website")}</ATabPanel>
        <ATabPanel value="admin-keys">{renderProviderSection("admin")}</ATabPanel>
        <ATabPanel value="admin-mcp">{renderMcpSection()}</ATabPanel>
        <ATabPanel value="website-settings">{renderSettingsSection("website")}</ATabPanel>
        <ATabPanel value="admin-settings">{renderSettingsSection("admin")}</ATabPanel>
      </ATabs>

      <AModal
        open={editTarget !== null}
        onClose={() => setEditTarget(null)}
        title={`Edit Provider · ${editTarget?.label ?? ""}`}
        description="Update label, provider type, Base URL, model, priority, or rotate API key."
        footer={
          <>
            <AButton variant="ghost" onClick={() => setEditTarget(null)}>
              Cancel
            </AButton>
            <AButton onClick={() => void handleSaveEdit()} disabled={editSaving}>
              {editSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save Changes
            </AButton>
          </>
        }
      >
        <div className="space-y-3.5">
          <AField label="Provider Name" required>
            <AInput
              value={editForm.label}
              onChange={(e) => setEditForm((f) => ({ ...f, label: e.target.value }))}
            />
          </AField>
          <AField label="Provider Type">
            <ASelect
              value={editForm.provider}
              onChange={(v) => setEditForm((f) => ({ ...f, provider: v as ProviderId }))}
              options={EDIT_PROVIDER_OPTIONS}
            />
          </AField>
          <AField label="New API Key (leave blank to keep existing)">
            <AInput
              type="password"
              value={editForm.api_key}
              onChange={(e) => setEditForm((f) => ({ ...f, api_key: e.target.value }))}
              placeholder={editTarget?.api_key_masked || "Leave empty to keep current key"}
              autoComplete="off"
            />
          </AField>
          <AField label="Base URL (HTTPS)">
            <AInput
              value={editForm.base_url}
              onChange={(e) => setEditForm((f) => ({ ...f, base_url: e.target.value }))}
              placeholder="https://api.example.com/v1"
            />
          </AField>
          <div className="grid gap-3 sm:grid-cols-2">
            <AField label="Active Model">
              <AInput
                value={editForm.active_model}
                onChange={(e) => setEditForm((f) => ({ ...f, active_model: e.target.value }))}
                placeholder="Model ID"
              />
            </AField>
            <AField label="Priority">
              <AInput
                type="number"
                min={1}
                max={999}
                value={editForm.priority}
                onChange={(e) => setEditForm((f) => ({ ...f, priority: e.target.value }))}
              />
            </AField>
          </div>
          <ASwitch
            checked={editForm.rescan}
            onChange={(v) => setEditForm((f) => ({ ...f, rescan: v }))}
            label="Re-scan & verify immediately after saving"
            hint="Runs the 5-step discovery and connection verification against the updated settings."
          />
        </div>
      </AModal>

      <AConfirm
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title="Delete AI Provider?"
        message={
          <>
            Provider <b>{deleteTarget?.label}</b> will be permanently removed from the{" "}
            <b>{deleteTarget?.ai_scope === "admin" ? "Admin AI" : "Website AI"}</b> chain.
          </>
        }
        confirmLabel="Delete"
        danger
        busy={deleting}
      />
    </>
  );
}
