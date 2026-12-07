import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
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
} from "lucide-react";
import {
  AButton,
  AConfirm,
  AField,
  AInput,
  APageHeader,
  APanel,
  ASelect,
  ASwitch,
  ATabs,
  ATabPanel,
  ATextarea,
} from "@/components/admin/controls";
import { ABadge } from "@/components/admin/controls";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { addAiKey, rediscoverAiKey } from "@/lib/ai-discovery.functions";
import { testSiteAssistant, getAiChainStatus } from "@/lib/site-ai.functions";

export const Route = createFileRoute("/admin/ai-settings")({
  head: () => ({ meta: [{ title: "AI Settings" }] }),
  component: AiSettingsPage,
});

type KeyRow = {
  id: string;
  label: string;
  provider_kind: "google" | "openai" | "anthropic" | "xai" | "groq" | "custom";
  default_model: string | null;
  active_model: string | null;
  discovered_models: string[] | null;
  base_url: string | null;
  is_active: boolean;
  priority: number | null;
  chain_status: string | null;
  cooldown_until: string | null;
  last_error: string | null;
};

/** Providers this self-hosted install supports. Empty ⇒ hide the provider controls. */
const PROVIDER_OPTIONS = [
  { value: "google", label: "Google Gemini", model: "gemini-3.5-flash", baseUrl: "" },
  { value: "openai", label: "OpenAI (ChatGPT)", model: "gpt-4o-mini" },
  { value: "anthropic", label: "Anthropic Claude", model: "claude-3-5-sonnet-latest" },
  { value: "xai", label: "xAI (Grok)", model: "grok-2-latest", baseUrl: "https://api.x.ai/v1" },
  {
    value: "groq",
    label: "Groq",
    model: "llama-3.3-70b-versatile",
    baseUrl: "https://api.groq.com/openai/v1",
  },
  { value: "custom", label: "Custom OpenAI-compatible", model: "", baseUrl: "" },
] as const;

/** Legacy DB rows may carry a provider this install no longer supports. */
const SUPPORTED_PROVIDERS: readonly string[] = PROVIDER_OPTIONS.map((p) => p.value);

/** The 5 pipeline steps, mirrored from src/lib/ai-verify.server.ts. */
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
                <span className="ml-1 break-words text-muted-foreground">{done.detail}</span>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AiSettingsPage() {
  const [rows, setRows] = useState<KeyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("keys");
  const [deleteTarget, setDeleteTarget] = useState<KeyRow | null>(null);
  const [form, setForm] = useState({
    label: "",
    api_key: "",
    base_url: "",
    provider: "auto" as "auto" | "google" | "openai" | "anthropic" | "xai" | "groq" | "custom",
  });
  const [prompt, setPrompt] = useState("");
  const [promptSaving, setPromptSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState("");
  const [pipeline, setPipeline] = useState<PipelineStep[]>([]);
  const runTest = useServerFn(testSiteAssistant);
  const loadChainFn = useServerFn(getAiChainStatus);
  const [chain, setChain] = useState<any>(null);

  const loadChain = async () => {
    try {
      setChain(await (loadChainFn as any)({ data: {} }));
    } catch {
      setChain(null);
    }
  };

  const runAssistantTest = async () => {
    setTesting(true);
    setTestResult("");
    try {
      const res: any = await (runTest as any)({ data: {} });
      setTestResult(
        res.ok
          ? `✅ Working — ${res.provider} / ${res.model} (${res.source})${
              res.errors?.length ? `\nSkipped:\n• ${res.errors.join("\n• ")}` : ""
            }`
          : `❌ No working model found:\n• ${(res.errors ?? []).join("\n• ")}`,
      );
    } catch (e: any) {
      setTestResult(`❌ ${e?.message ?? "Test failed"}`);
    } finally {
      setTesting(false);
      loadChain();
    }
  };
  const loadPrompt = async () => {
    const { data } = await (supabase as any)
      .from("app_config")
      .select("value")
      .eq("key", "site_assistant_prompt")
      .maybeSingle();
    const v = (data as any)?.value;
    setPrompt(String(v && typeof v === "object" ? (v.value ?? "") : (v ?? "")));
  };
  const savePrompt = async () => {
    setPromptSaving(true);
    const { error } = await (supabase as any)
      .from("app_config")
      .upsert({ key: "site_assistant_prompt", value: { value: prompt }, is_public: true }, { onConflict: "key" });
    setPromptSaving(false);
    setMsg(error ? error.message : "System prompt saved ✓");
  };

  const addFn = useServerFn(addAiKey);
  const rediscoverFn = useServerFn(rediscoverAiKey);

  const load = async () => {
    setLoading(true);
    const { data } = await (supabase as any)
      .from("ai_api_keys")
      .select(
        "id,label,provider_kind,default_model,active_model,discovered_models,base_url,is_active,priority,chain_status,cooldown_until,last_error",
      )
      .order("priority", { ascending: true })
      .order("created_at", { ascending: false });
    setRows((data ?? []) as KeyRow[]);
    setLoading(false);
  };
  useEffect(() => {
    load();
    loadPrompt();
    loadChain();
  }, []);

  const add = async () => {
    if (!form.label.trim() || !form.api_key.trim()) {
      setMsg("Label ও API key দাও");
      return;
    }
    setBusy(true);
    setPipeline([]);
    setMsg("Running verification pipeline…");
    try {
      const res: any = await addFn({
        data: {
          label: form.label.trim(),
          api_key: form.api_key.trim(),
          base_url: form.base_url.trim() || undefined,
          provider: form.provider === "auto" ? undefined : form.provider,
        },
      });
      setPipeline(res.steps ?? []);
      if (res.ok) {
        setForm({ label: "", api_key: "", base_url: "", provider: "auto" });
        setMsg(
          `🟢 Verified — ${res.verifiedModel} কাজ করছে · ${res.providerLabel}${
            res.untestedModels?.length
              ? ` · ${res.untestedModels.length} discovered but untested`
              : ""
          }${res.suspiciousAggregator ? " · ⚠ aggregator/proxy suspected" : ""}`,
        );
      } else {
        setMsg(res.reason ?? "❌ Verification failed");
      }
      load();
      loadChain();
    } catch (e: any) {
      setMsg(`Error: ${e?.message ?? String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const rediscover = async (id: string) => {
    setBusy(true);
    setPipeline([]);
    setMsg("Re-running full 5-step pipeline…");
    try {
      const res: any = await rediscoverFn({ data: { id } });
      setPipeline(res.steps ?? []);
      setMsg(
        res.ok
          ? `🟢 Verified — ${res.verifiedModel} কাজ করছে · ${res.models.length} models discovered${
              res.suspiciousAggregator ? " · ⚠ aggregator/proxy suspected" : ""
            }`
          : (res.reason ?? "❌ Verification failed"),
      );
      load();
      loadChain();
    } catch (e: any) {
      setMsg(`Error: ${e?.message ?? String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (id: string, model: string) => {
    await (supabase as any)
      .from("ai_api_keys")
      .update({ active_model: model, default_model: model })
      .eq("id", id);
    load();
  };

  const toggle = async (row: KeyRow) => {
    await (supabase as any)
      .from("ai_api_keys")
      .update({ is_active: !row.is_active })
      .eq("id", row.id);
    load();
  };
  /** Move a key to the front of the shared fallback chain. */
  const makeFirst = async (row: KeyRow) => {
    const min = Math.min(...rows.map((r) => Number(r.priority ?? 100)), 100);
    await (supabase as any)
      .from("ai_api_keys")
      .update({
        priority: min - 1,
        is_active: true,
        chain_status: "unknown",
        cooldown_until: null,
      })
      .eq("id", row.id);
    await load();
    await runAssistantTest();
  };

  const del = async (id: string) => {
    await (supabase as any).from("ai_api_keys").delete().eq("id", id);
    setDeleteTarget(null);
    load();
  };

  return (
    <>
      <APageHeader
        crumbs={[{ label: "Admin" }, { label: "AI Settings" }]}
        title="AI API Keys"
        description="শুধু নাম + API key দাও — provider auto-detect হবে, সব model auto-discover হবে, কাজ না করলে চুপচাপ পরবর্তী model-এ switch হবে।"
      />

      <ATabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "keys", label: "API Keys", count: rows.length || undefined },
          { value: "assistant", label: "Site Assistant" },
        ]}
      >
        <ATabPanel value="keys">
          <div className="space-y-4">
            <APanel title="Add API key" subtitle="Keys are stored server-side and never displayed in full">
              <div className="space-y-4">
                <AField label="Name" required>
                  <AInput
                    value={form.label}
                    onChange={(e) => setForm({ ...form, label: e.target.value })}
                    placeholder="Name — e.g. My Gemini, Work Groq"
                  />
                </AField>
                <AField label="Provider">
                  <ASelect
                    value={form.provider}
                    onChange={(v) => setForm({ ...form, provider: v as any })}
                    options={[
                      { value: "auto", label: "Auto-detect Provider from API key" },
                      { value: "google", label: "Google Gemini" },
                      { value: "groq", label: "Groq AI" },
                      { value: "mistral", label: "Mistral" },
                      { value: "openai", label: "OpenAI (ChatGPT)" },
                      { value: "anthropic", label: "Anthropic Claude" },
                      { value: "xai", label: "xAI (Grok)" },
                      { value: "custom", label: "Custom OpenAI-compatible" },
                    ]}
                  />
                </AField>
                <AField label="API key" required>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <AInput
                      type="password"
                      value={form.api_key}
                      onChange={(e) => setForm({ ...form, api_key: e.target.value })}
                      placeholder="API key — AQ.Ab… / AIza… / sk-… / sk-ant-… / xai-… / gsk_… / sk-or-…"
                      autoComplete="off"
                      className="pl-9"
                    />
                  </div>
                </AField>
                <AField label="Base URL (optional)" hint="Only for custom / OpenRouter endpoints.">
                  <AInput
                    value={form.base_url}
                    onChange={(e) => setForm({ ...form, base_url: e.target.value })}
                    placeholder="Base URL (optional — শুধু custom/OpenRouter-এর জন্য)"
                  />
                </AField>
                <p className="text-[11px] text-muted-foreground">
                  Jules API URL (<code>https://jules.googleapis.com/v1alpha</code>) দিলে key verify হবে, কিন্তু
                  Jules হলো Google-এর coding-agent API — এতে chat model নেই। তাই chat automatic ভাবে একই key দিয়ে
                  Gemini endpoint-এ চলবে (Google AI Studio-তে Gemini API enable থাকতে হবে)।
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <AButton onClick={() => void add()} disabled={busy}>
                    {busy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}{" "}
                    Add & Auto-Discover
                  </AButton>
                  {msg && <span className="text-[12px] text-muted-foreground">{msg}</span>}
                </div>
                <PipelineView steps={pipeline} running={busy} />
              </div>
            </APanel>

            <APanel title="Saved keys" subtitle="Every saved, working key joins the shared fallback chain in priority order">
              {loading ? (
                <div className="text-sm text-muted-foreground">Loading…</div>
              ) : rows.length === 0 ? (
                <div className="text-sm text-muted-foreground">
                  Extra key optional — credit শেষ হলে fallback হিসেবে উপরে থেকে Gemini/OpenAI/custom key যোগ করো।
                </div>
              ) : (
                <div className="space-y-3">
                  {rows.map((r) => (
                    <div
                      key={r.id}
                      className="space-y-3 rounded-xl border border-border bg-muted/40 p-4 text-[12px]"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="break-words text-sm font-semibold">
                            {r.label} <span className="font-normal text-muted-foreground">· {r.provider_kind}</span>
                            {!SUPPORTED_PROVIDERS.includes(String(r.provider_kind)) && (
                              <ABadge tone="warning" className="ml-2">
                                unsupported provider · deactivate & re-add
                              </ABadge>
                            )}
                          </div>
                          <div className="mt-1 break-words text-[11px] text-muted-foreground">
                            active: <b>{r.active_model ?? r.default_model ?? "—"}</b>
                            {r.discovered_models?.length
                              ? ` · ${r.discovered_models.length} models discovered`
                              : " · 0 models"}
                            {` · chain #${r.priority ?? 100}`}
                            {r.chain_status && r.chain_status !== "ok" ? ` · ${r.chain_status}` : ""}
                            {r.cooldown_until && new Date(r.cooldown_until) > new Date()
                              ? ` · resting until ${new Date(r.cooldown_until).toLocaleTimeString()}`
                              : ""}
                          </div>
                          {r.last_error ? (
                            <div className="mt-2 break-words rounded-xl bg-amber-500/10 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-300">
                              ⚠ {r.last_error}
                            </div>
                          ) : null}
                        </div>
                        <ASwitch
                          checked={r.is_active}
                          onChange={() => void toggle(r)}
                          label={r.is_active ? "Active" : "Off"}
                        />
                      </div>
                      {r.discovered_models && r.discovered_models.length > 0 && (
                        <AField label="Active model">
                          <ASelect
                            value={r.active_model ?? r.default_model ?? ""}
                            onChange={(v) => void setActive(r.id, v)}
                            options={r.discovered_models.map((m) => ({ value: m, label: m }))}
                          />
                        </AField>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <AButton variant="outline" size="sm" onClick={() => void rediscover(r.id)} disabled={busy}>
                          <RefreshCw className="h-3.5 w-3.5" /> Rediscover
                        </AButton>
                        <AButton
                          variant={chain?.inUse && chain.inUse.rowId === r.id ? "subtle" : "outline"}
                          size="sm"
                          onClick={() => void makeFirst(r)}
                          disabled={busy || testing}
                        >
                          <Globe className="h-3.5 w-3.5" />{" "}
                          {chain?.inUse && chain.inUse.rowId === r.id ? "Currently in use" : "Prefer first"}
                        </AButton>
                        <AButton variant="outline" size="sm" onClick={() => void toggle(r)}>
                          {r.is_active ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <Power className="h-3.5 w-3.5" />
                          )}{" "}
                          {r.is_active ? "Active" : "Off"}
                        </AButton>
                        <AButton variant="danger" size="sm" onClick={() => setDeleteTarget(r)}>
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </AButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </APanel>
          </div>
        </ATabPanel>

        <ATabPanel value="assistant">
          <APanel title="Site assistant" subtitle="Homepage, voice and admin assistants share one fallback chain">
            <div className="space-y-4 text-[12px]">
              <p className="text-muted-foreground">
                The homepage assistant, voice assistant and admin assistant all use ONE shared fallback
                chain: every saved, working key in priority order. A new verified key joins the chain
                automatically, and a key that runs out of credit or hits a rate limit is skipped until it
                recovers — nothing to switch on manually. You can also set
                <code className="mx-1 rounded bg-muted px-1">AI_PROVIDER</code>,
                <code className="mx-1 rounded bg-muted px-1">AI_API_KEY</code>,
                <code className="mx-1 rounded bg-muted px-1">AI_MODEL</code> and
                <code className="mx-1 rounded bg-muted px-1">AI_BASE_URL</code>
                as environment variables as a fallback.
              </p>
              {chain ? (
                <div className="rounded-xl border border-border bg-muted/40 p-3">
                  <div className="mb-2 font-semibold">Active fallback chain</div>
                  <div className="mb-2 text-[12px]">
                    {chain.inUse ? (
                      <ABadge tone="success" dot>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Currently in use: {chain.inUse.label} ·{" "}
                        {chain.inUse.model}
                      </ABadge>
                    ) : (
                      <ABadge tone="danger" dot>
                        <XCircle className="h-3.5 w-3.5" /> No working key in the chain
                      </ABadge>
                    )}
                  </div>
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
                </div>
              ) : null}
              <AField label="System prompt (extra instructions)">
                <ATextarea
                  rows={5}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="e.g. Always answer in English, mention the 24/7 WhatsApp support, never promise refunds after 7 days…"
                />
              </AField>
              <div>
                <AButton onClick={() => void savePrompt()} disabled={promptSaving}>
                  {promptSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save prompt
                </AButton>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-3">
                <div className="mb-2 font-semibold">Health check</div>
                <AButton variant="secondary" onClick={() => void runAssistantTest()} disabled={testing}>
                  {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Test assistant
                </AButton>
                {testResult ? (
                  <div className="mt-2 whitespace-pre-wrap text-[12px] text-muted-foreground">
                    {testResult}
                  </div>
                ) : null}
              </div>
            </div>
          </APanel>
        </ATabPanel>
      </ATabs>

      <AConfirm
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && void del(deleteTarget.id)}
        title="Delete this key?"
        message={
          <>
            Key <b>{deleteTarget?.label}</b> will be removed from the fallback chain. This
            cannot be undone.
          </>
        }
        confirmLabel="Delete"
        danger
      />
    </>
  );
}
