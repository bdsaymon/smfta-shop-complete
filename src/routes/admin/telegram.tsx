import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  AButton,
  AField,
  AInput,
  APageHeader,
  APanel,
  ASwitch,
  ATextarea,
  ABadge,
} from "@/components/admin/controls";
import { Save, Send, Copy, ShieldCheck, KeyRound, Trash2 } from "lucide-react";
import { supabase } from "@/lib/db";
import { getApiBaseUrl } from "@/lib/api-url";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { toast } from "sonner";
import {
  getTelegramBotStatus,
  saveTelegramCredentials,
} from "@/lib/telegram-status.functions";
import { sendTelegramTestMessage } from "@/lib/telegram-test.functions";
import {
  createLiveChatPairingCode,
  getLiveChatAdminStatus,
} from "@/lib/live-chat-admin.functions";

export const Route = createFileRoute("/admin/telegram")({
  head: () => ({ meta: [{ title: "টেলিগ্রাম / Telegram" }] }),
  component: TelegramPage,
});

type CredentialSource = "env" | "encrypted_db" | "missing";

type BotStatusState = {
  hasToken: boolean;
  hasAdminChatId: boolean;
  hasSecret: boolean;
  configured: boolean;
  linkedViaPairing: boolean;
  missing: string[];
  recommendedMissing: string[];
  sources: {
    token: CredentialSource;
    adminChatId: CredentialSource;
    webhookSecret: CredentialSource;
  };
  masked: {
    token: string | null;
    adminChatId: string | null;
    webhookSecret: string | null;
  };
};

const NON_SECRET_KEYS = [
  "telegram_enabled",
  "telegram_channel_id",
  "telegram_welcome_message",
  "telegram_order_notifications",
];

function sourceLabel(src: CredentialSource): string {
  if (src === "env") return "Server Env";
  if (src === "encrypted_db") return "Encrypted Server Vault";
  return "Missing";
}

function TelegramPage() {
  const [values, setValues] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);

  // Write-only secret inputs — raw secrets are NEVER read back from the server.
  const [newBotToken, setNewBotToken] = useState("");
  const [newAdminChatId, setNewAdminChatId] = useState("");
  const [newWebhookSecret, setNewWebhookSecret] = useState("");
  const [savingCreds, setSavingCreds] = useState(false);

  const [botStatus, setBotStatus] = useState<BotStatusState | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);

  const [liveStatus, setLiveStatus] = useState<{
    hasToken: boolean;
    hasEnvAdminChatId: boolean;
    linkedViaPairing: boolean;
    linkedChatIdMasked: string | null;
    configured: boolean;
  } | null>(null);
  const [liveFailed, setLiveFailed] = useState(false);
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string } | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const refreshStatus = async () => {
    try {
      const [bs, ls] = await Promise.all([
        getTelegramBotStatus(),
        getLiveChatAdminStatus(),
      ]);
      setBotStatus(bs as BotStatusState);
      setStatusFailed(false);
      setLiveStatus(ls);
      setLiveFailed(false);
    } catch {
      setStatusFailed(true);
      setLiveFailed(true);
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      const apiBase = getApiBaseUrl() || window.location.origin;
      setWebhookUrl(`${apiBase}/api/telegram-webhook`);
    }
    void refreshStatus();
  }, []);

  const load = async () => {
    const { data } = await supabase
      .from("app_config")
      .select("key,value")
      .in("key", NON_SECRET_KEYS);
    const next: Record<string, any> = {};
    for (const r of data ?? []) {
      next[r.key] =
        typeof r.value === "object" && r.value && "value" in r.value ? r.value.value : r.value;
    }
    setValues(next);
  };

  useEffect(() => {
    void load();
  }, []);
  useAdminRealtime(["app_config"], load);

  const set = (k: string, v: any) => setValues((s) => ({ ...s, [k]: v }));

  const savePreferences = async () => {
    setSaving(true);
    const { error } = await supabase.from("app_config").upsert(
      NON_SECRET_KEYS.map((key) => ({
        key,
        value: { value: values[key] ?? null },
        is_public: false,
      })),
      { onConflict: "key" },
    );
    setSaving(false);
    if (error) toast.error(error.message);
    else toast.success("Telegram notification settings saved ✓");
  };

  const handleSaveCredentials = async () => {
    if (!newBotToken.trim() && !newAdminChatId.trim() && !newWebhookSecret.trim()) {
      toast.error("Enter at least one credential to update.");
      return;
    }
    setSavingCreds(true);
    try {
      const updated = await saveTelegramCredentials({
        data: {
          ...(newBotToken.trim() ? { botToken: newBotToken.trim() } : {}),
          ...(newAdminChatId.trim() ? { adminChatId: newAdminChatId.trim() } : {}),
          ...(newWebhookSecret.trim() ? { webhookSecret: newWebhookSecret.trim() } : {}),
        },
      });
      setBotStatus(updated as BotStatusState);
      setNewBotToken("");
      setNewAdminChatId("");
      setNewWebhookSecret("");
      await refreshStatus();
      toast.success("Telegram credentials encrypted & saved on server ✓");
    } catch (e: any) {
      toast.error(e?.message ?? "Could not save Telegram credentials.");
    } finally {
      setSavingCreds(false);
    }
  };

  const handleClearCredential = async (
    field: "clearBotToken" | "clearAdminChatId" | "clearWebhookSecret",
  ) => {
    setSavingCreds(true);
    try {
      const updated = await saveTelegramCredentials({
        data: { [field]: true },
      });
      setBotStatus(updated as BotStatusState);
      await refreshStatus();
      toast.success("Stored credential cleared from server vault.");
    } catch (e: any) {
      toast.error(e?.message ?? "Could not clear credential.");
    } finally {
      setSavingCreds(false);
    }
  };

  const testDisabled = testBusy || !botStatus?.configured;

  const sendTest = async () => {
    setTestBusy(true);
    setTestResult(null);
    try {
      const res = await sendTelegramTestMessage({ data: {} });
      if (res.sent) {
        setTestResult({
          ok: true,
          text: "✅ Test message sent — check the admin chat on Telegram.",
        });
      } else {
        setTestResult({ ok: false, text: res.error ?? "Test message failed." });
      }
    } catch (e: any) {
      setTestResult({
        ok: false,
        text: e?.message ?? String(e),
      });
    } finally {
      setTestBusy(false);
    }
  };

  const createPairing = async () => {
    setPairingBusy(true);
    try {
      const res = await createLiveChatPairingCode({ data: {} });
      setPairing(res);
      setLiveFailed(false);
      toast.success("পেয়ারিং কোড তৈরি হয়েছে — ১৫ মিনিটের মধ্যে ব্যবহার করুন।");
    } catch (e: any) {
      toast.error(e?.message ?? "কোড তৈরি করা যায়নি।");
    } finally {
      setPairingBusy(false);
    }
  };

  const copyPairing = async () => {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(`/start ${pairing.code}`);
      toast.success("কপি হয়েছে ✓");
    } catch {
      toast.error("কপি করা যায়নি — কোডটি হাতে লিখে নিন।");
    }
  };

  return (
    <>
      <APageHeader
        crumbs={[{ label: "Admin" }, { label: "Telegram" }]}
        title="Telegram"
        description="সার্ভার-সাইড এনক্রিপ্টেড বট ক্রেডেনশিয়াল, কাস্টমার সাপোর্ট এসকালেশন ও অর্ডার নোটিফিকেশন।"
        actions={
          <AButton onClick={() => void savePreferences()} disabled={saving}>
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "Save Preferences"}
          </AButton>
        }
      />

      <APanel title="Bot status" subtitle="Live status from server environment & encrypted server vault">
        {statusFailed ? (
          <p className="text-sm text-muted-foreground">
            বটের স্ট্যাটাস যাচাই করা যায়নি (সার্ভারে পৌঁছানো যাচ্ছে না)। বট বন্ধ থাকলেও
            ম্যানুয়াল অ্যাডমিন-প্যানেল ফ্লো চলতে থাকবে।
          </p>
        ) : !botStatus ? (
          <p className="text-sm text-muted-foreground">স্ট্যাটাস দেখা হচ্ছে…</p>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              {botStatus.configured ? (
                <ABadge tone="success" dot>
                  টেলিগ্রাম অ্যাডমিন বট চালু আছে
                </ABadge>
              ) : (
                <ABadge tone="warning" dot>
                  টেলিগ্রাম অ্যাডমিন বট কনফিগারেশন অসম্পূর্ণ
                </ABadge>
              )}
              {botStatus.missing.length > 0 && (
                <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                  Missing required: {botStatus.missing.join(", ")}
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border/70 bg-muted/30 p-3">
                <div className="text-xs font-semibold text-muted-foreground">TELEGRAM_BOT_TOKEN</div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold">
                    {botStatus.masked.token ?? "Not set"}
                  </span>
                  <ABadge tone={botStatus.hasToken ? "success" : "warning"}>
                    {sourceLabel(botStatus.sources.token)}
                  </ABadge>
                </div>
              </div>
              <div className="rounded-xl border border-border/70 bg-muted/30 p-3">
                <div className="text-xs font-semibold text-muted-foreground">TELEGRAM_ADMIN_CHAT_ID</div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold">
                    {botStatus.masked.adminChatId ?? (botStatus.linkedViaPairing ? "Paired" : "Not set")}
                  </span>
                  <ABadge tone={botStatus.hasAdminChatId ? "success" : "warning"}>
                    {botStatus.linkedViaPairing ? "Pairing" : sourceLabel(botStatus.sources.adminChatId)}
                  </ABadge>
                </div>
              </div>
              <div className="rounded-xl border border-border/70 bg-muted/30 p-3">
                <div className="text-xs font-semibold text-muted-foreground">
                  TELEGRAM_WEBHOOK_SECRET (Optional)
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold">
                    {botStatus.masked.webhookSecret ?? "Not set"}
                  </span>
                  <ABadge tone={botStatus.hasSecret ? "success" : "neutral"}>
                    {sourceLabel(botStatus.sources.webhookSecret)}
                  </ABadge>
                </div>
              </div>
            </div>

            <p className="text-muted-foreground">
              Webhook URL:{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{webhookUrl}</code>
            </p>
            <p className="text-muted-foreground">
              কাস্টমার সাপোর্ট AI থেকে অ্যাডমিন এসকালেশন, নতুন পেমেন্ট প্রুফ (Approve/Reject), এবং অর্ডার নোটিফিকেশন স্বয়ংক্রিয়ভাবে এই বটে যাবে।
            </p>
          </div>
        )}
      </APanel>

      <APanel
        title="Encrypted Server Credentials"
        subtitle="Write-only AES-256-GCM encrypted server storage — secrets are never sent back to the browser"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong>Security Guarantee:</strong> Values saved here are encrypted with AES-256-GCM on
              the server before storage and are never returned to client-side JavaScript. Server
              environment variables (<code>TELEGRAM_BOT_TOKEN</code>,{" "}
              <code>TELEGRAM_ADMIN_CHAT_ID</code>, <code>TELEGRAM_WEBHOOK_SECRET</code>) always take
              precedence when set.
            </div>
          </div>

          <AField
            label="TELEGRAM_BOT_TOKEN (Required)"
            hint="Get from @BotFather → /newbot. Leave blank to keep the currently saved token."
          >
            <div className="flex gap-2">
              <AInput
                type="password"
                value={newBotToken}
                onChange={(e) => setNewBotToken(e.target.value)}
                placeholder={
                  botStatus?.hasToken
                    ? `Configured (${botStatus.masked.token}) — paste new token to rotate`
                    : "123456789:AAH..."
                }
                autoComplete="new-password"
                data-testid="telegram-bot-token-input"
              />
              {botStatus?.sources.token === "encrypted_db" && (
                <AButton
                  variant="secondary"
                  onClick={() => void handleClearCredential("clearBotToken")}
                  disabled={savingCreds}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </AButton>
              )}
            </div>
          </AField>

          <AField
            label="TELEGRAM_ADMIN_CHAT_ID (Required)"
            hint="Numeric Telegram user or group chat ID (send /start to your bot or @userinfobot to find it)."
          >
            <div className="flex gap-2">
              <AInput
                type="text"
                value={newAdminChatId}
                onChange={(e) => setNewAdminChatId(e.target.value)}
                placeholder={
                  botStatus?.hasAdminChatId
                    ? `Configured (${botStatus.masked.adminChatId ?? "Paired"}) — enter new ID to update`
                    : "e.g. 123456789"
                }
                autoComplete="off"
                data-testid="telegram-admin-chat-id-input"
              />
              {botStatus?.sources.adminChatId === "encrypted_db" && (
                <AButton
                  variant="secondary"
                  onClick={() => void handleClearCredential("clearAdminChatId")}
                  disabled={savingCreds}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </AButton>
              )}
            </div>
          </AField>

          <AField
            label="TELEGRAM_WEBHOOK_SECRET (Recommended)"
            hint="Optional 8+ char secret verified via X-Telegram-Bot-Api-Secret-Token header on /api/telegram-webhook."
          >
            <div className="flex gap-2">
              <AInput
                type="password"
                value={newWebhookSecret}
                onChange={(e) => setNewWebhookSecret(e.target.value)}
                placeholder={
                  botStatus?.hasSecret
                    ? `Configured (${botStatus.masked.webhookSecret}) — paste new secret to rotate`
                    : "Random letters/numbers (8+ chars)"
                }
                autoComplete="new-password"
                data-testid="telegram-webhook-secret-input"
              />
              {botStatus?.sources.webhookSecret === "encrypted_db" && (
                <AButton
                  variant="secondary"
                  onClick={() => void handleClearCredential("clearWebhookSecret")}
                  disabled={savingCreds}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </AButton>
              )}
            </div>
          </AField>

          <div className="flex flex-wrap items-center gap-2">
            <AButton
              onClick={() => void handleSaveCredentials()}
              disabled={savingCreds}
              data-testid="save-telegram-credentials-btn"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {savingCreds ? "Encrypting & Saving…" : "Save Encrypted Credentials"}
            </AButton>
          </div>
        </div>
      </APanel>

      <APanel
        title="লাইভ চ্যাট ↔ Telegram পেয়ারিং"
        subtitle="Admin chat ID সরাসরি না বসিয়েও এককালীন কোড দিয়ে বট পেয়ার করা যায়"
      >
        {liveFailed ? (
          <p className="text-sm text-muted-foreground">
            লাইভ চ্যাটের অবস্থা যাচাই করা যায়নি (সার্ভারে পৌঁছানো যাচ্ছে না)।
          </p>
        ) : !liveStatus ? (
          <p className="text-sm text-muted-foreground">অবস্থা দেখা হচ্ছে…</p>
        ) : (
          <div className="space-y-4 text-sm">
            {liveStatus.configured ? (
              <div className="space-y-2">
                <ABadge tone="success" dot>
                  Telegram অ্যাডমিন চ্যাট যুক্ত আছে
                </ABadge>
                <p className="text-muted-foreground">
                  চ্যাট আইডি: <code>{liveStatus.linkedChatIdMasked ?? "Configured"}</code>
                  {liveStatus.linkedViaPairing ? " (পেয়ারিং কোড দিয়ে যুক্ত)" : ""}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <ABadge tone="warning" dot>
                  Telegram অ্যাডমিন চ্যাট এখনো যুক্ত হয়নি
                </ABadge>
                <p className="text-muted-foreground">
                  {!liveStatus.hasToken
                    ? "প্রথমে উপরে TELEGRAM_BOT_TOKEN সেভ করুন অথবা সার্ভার env-এ বসান।"
                    : "উপরে TELEGRAM_ADMIN_CHAT_ID বসান অথবা নিচের পেয়ারিং কোড তৈরি করে বটকে পাঠান।"}
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <AButton
                variant="secondary"
                onClick={() => void createPairing()}
                disabled={pairingBusy || !liveStatus.hasToken}
              >
                <Send className="h-3.5 w-3.5" />
                {pairingBusy ? "তৈরি হচ্ছে…" : "নতুন কোড তৈরি করুন"}
              </AButton>
            </div>
            {pairing && (
              <div className="space-y-1 rounded-xl border border-border/70 bg-muted/40 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded bg-background px-2 py-1 text-base font-bold tracking-widest">
                    /start {pairing.code}
                  </code>
                  <AButton variant="secondary" onClick={() => void copyPairing()}>
                    <Copy className="h-3.5 w-3.5" /> কপি
                  </AButton>
                </div>
                <p className="text-xs text-muted-foreground">
                  মেয়াদ: {new Date(pairing.expiresAt).toLocaleString("en-GB")} পর্যন্ত বৈধ।
                </p>
              </div>
            )}
          </div>
        )}
      </APanel>

      <APanel title="Notification preferences" subtitle="Non-secret Telegram notification options">
        <div className="space-y-5">
          <ASwitch
            checked={!!values.telegram_enabled}
            onChange={(v) => set("telegram_enabled", v)}
            label="Enable bot notifications"
            hint="Turn order and channel notifications on or off."
          />
          <AField label="Channel ID (optional)">
            <AInput
              value={values.telegram_channel_id || ""}
              onChange={(e) => set("telegram_channel_id", e.target.value)}
              placeholder="@channel_name"
            />
          </AField>
          <AField label="Welcome message">
            <ATextarea
              rows={3}
              value={values.telegram_welcome_message || ""}
              onChange={(e) => set("telegram_welcome_message", e.target.value)}
              placeholder="স্বাগতম!"
            />
          </AField>
          <ASwitch
            checked={!!values.telegram_order_notifications}
            onChange={(v) => set("telegram_order_notifications", v)}
            label="Order notifications"
            hint="Send a Telegram message to the admin chat when a new order arrives."
          />
        </div>
      </APanel>

      <APanel title="Test message" subtitle="Sends a real test message via the server-side Telegram Bot">
        <div className="space-y-3">
          {botStatus && !botStatus.configured && (
            <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
              Missing: {botStatus.missing.join(", ")} — configure above or in server environment variables, then test.
            </p>
          )}
          <div>
            <AButton
              variant="secondary"
              onClick={() => void sendTest()}
              disabled={testDisabled}
              data-testid="telegram-send-test-btn"
            >
              <Send className="h-3.5 w-3.5" />
              {testBusy ? "Sending…" : "Send test message"}
            </AButton>
          </div>
          {testResult && (
            <p
              role="status"
              className={`rounded-xl px-3 py-2 text-sm font-medium ${
                testResult.ok
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "bg-red-500/10 text-red-700 dark:text-red-300"
              }`}
            >
              {testResult.text}
            </p>
          )}
        </div>
      </APanel>
    </>
  );
}
