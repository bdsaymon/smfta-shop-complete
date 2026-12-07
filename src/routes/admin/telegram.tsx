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
import { Eye, EyeOff, Save, Send, Copy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRealtime } from "@/hooks/use-admin-realtime";
import { toast } from "sonner";
import { getTelegramBotStatus } from "@/lib/telegram-status.functions";
import { sendTelegramTestMessage } from "@/lib/telegram-test.functions";
import {
  createLiveChatPairingCode,
  getLiveChatAdminStatus,
} from "@/lib/live-chat-admin.functions";

export const Route = createFileRoute("/admin/telegram")({
  head: () => ({ meta: [{ title: "টেলিগ্রাম / Telegram" }] }),
  component: TelegramPage,
});

function TelegramPage() {
  const [values, setValues] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  // Live bot status (env-based only — the token itself is never sent here).
  const [botStatus, setBotStatus] = useState<{
    hasToken: boolean;
    hasAdminChatId: boolean;
    hasSecret: boolean;
    configured: boolean;
    linkedViaPairing?: boolean;
  } | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  // Live Chat ↔ Telegram pairing (v9.3) — token is never handled here.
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
  const [showToken, setShowToken] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (typeof window !== "undefined") {
      setWebhookUrl(`${window.location.origin}/api/telegram-webhook`);
    }
    getTelegramBotStatus()
      .then((s) => setBotStatus(s))
      .catch(() => setStatusFailed(true));
    getLiveChatAdminStatus()
      .then((s) => setLiveStatus(s))
      .catch(() => setLiveFailed(true));
  }, []);
  const keys = [
    "telegram_enabled",
    "telegram_bot_token",
    "telegram_channel_id",
    "telegram_admin_chat_id",
    "telegram_welcome_message",
    "telegram_order_notifications",
  ];
  const load = async () => {
    const { data } = await supabase.from("app_config").select("key,value").in("key", keys);
    const next: Record<string, any> = {};
    for (const r of data ?? [])
      next[r.key] =
        typeof r.value === "object" && r.value && "value" in r.value ? r.value.value : r.value;
    setValues(next);
  };
  useEffect(() => {
    load();
  }, []);
  useAdminRealtime(["app_config"], load);
  const set = (k: string, v: any) => setValues((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from("app_config").upsert(
      keys.map((key) => ({ key, value: { value: values[key] ?? null }, is_public: false })),
      { onConflict: "key" },
    );
    setSaving(false);
    // BUG-12: native alert() নয় — sonner টোস্ট।
    if (error) toast.error(error.message);
    else toast.success("Saved ✓");
  };

  const savedToken = String(values.telegram_bot_token ?? "").trim();
  const envTokenMissing = botStatus ? !botStatus.hasToken : false;
  const testDisabled = testBusy || !botStatus || envTokenMissing || !savedToken;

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
      // In local mode the server function fails auth — say so honestly.
      setTestResult({
        ok: false,
        text: `Could not send (likely local mode — test messages need the real deployment): ${e?.message ?? String(e)}`,
      });
    } finally {
      setTestBusy(false);
    }
  };

  // Live Chat pairing (v9.3): mint a one-time code, show it once. The
  // bot token is never involved — it stays in the Vercel env.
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
        description="বট টোকেন, চ্যানেল ও অর্ডার নোটিফিকেশন — এক জায়গায়।"
        actions={
          <AButton onClick={() => void save()} disabled={saving}>
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "Save"}
          </AButton>
        }
      />

      <APanel title="Bot status" subtitle="Live status from the server environment">
        {statusFailed ? (
          <p className="text-sm text-muted-foreground">
            বটের স্ট্যাটাস যাচাই করা যায়নি (সার্ভারে পৌঁছানো যাচ্ছে না)। বট বন্ধ থাকলেও
            ম্যানুয়াল অ্যাডমিন-প্যানেল ফ্লো চলতে থাকবে।
          </p>
        ) : !botStatus ? (
          <p className="text-sm text-muted-foreground">স্ট্যাটাস দেখা হচ্ছে…</p>
        ) : botStatus.configured ? (
          <div className="space-y-3 text-sm">
            <ABadge tone="success" dot>
              টেলিগ্রাম অ্যাডমিন বট চালু আছে
            </ABadge>
            <p className="text-muted-foreground">
              নতুন পেমেন্ট প্রুফ এলে Approve / Reject বোতামসহ নোটিফিকেশন আসবে।
            </p>
            <p className="text-muted-foreground">
              Webhook URL:{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{webhookUrl}</code>
            </p>
            <p className="text-muted-foreground">
              বট কমান্ড: <code className="text-xs">/user 017XXXXXXXX</code> অথবা{" "}
              <code className="text-xs">#017XXXXXXXX</code> — নম্বর দিয়ে গ্রাহক খুঁজুন।
            </p>
            {!botStatus.hasSecret && (
              <p className="text-sm font-medium text-amber-700">
                ⚠️ Webhook secret বসানো হয়নি — TELEGRAM_WEBHOOK_SECRET env যোগ করলে webhook
                আরও নিরাপদ হবে।
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <ABadge tone="warning" dot>
              টেলিগ্রাম অ্যাডমিন বট বন্ধ আছে
            </ABadge>
            <p className="text-muted-foreground">
              Vercel env-এ {!botStatus.hasToken && <code>TELEGRAM_BOT_TOKEN</code>}
              {!botStatus.hasToken && !botStatus.hasAdminChatId && " ও "}
              {!botStatus.hasAdminChatId && <code>TELEGRAM_ADMIN_CHAT_ID</code>} বসান, তারপর
              redeploy করুন। বট বন্ধ থাকলেও ম্যানুয়াল অ্যাডমিন-প্যানেল ফ্লো চলতে থাকবে।
            </p>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>
                Telegram-এ @BotFather → /newbot → token কপি করুন (কোডে লিখবেন না)।
              </li>
              <li>
                Vercel → Settings → Environment Variables-এ{" "}
                <code>TELEGRAM_BOT_TOKEN</code> ও <code>TELEGRAM_ADMIN_CHAT_ID</code> বসান
                (ঐচ্ছিক: <code>TELEGRAM_WEBHOOK_SECRET</code>)।
              </li>
              <li>
                Webhook সেট করুন:{" "}
                <code className="break-all rounded bg-muted px-1.5 py-0.5 text-xs">
                  https://api.telegram.org/bot&lt;TOKEN&gt;/setWebhook?url=
                  {webhookUrl || "https://<domain>/api/telegram-webhook"}
                </code>
              </li>
              <li>
                বটকে /start পাঠান — প্রত্যাখ্যান বার্তায় আপনার chat id দেখাবে, সেটাই
                TELEGRAM_ADMIN_CHAT_ID-এ বসান।
              </li>
            </ol>
          </div>
        )}
      </APanel>

      <APanel
        title="লাইভ চ্যাট ↔ Telegram"
        subtitle="ভিজিটর মানুষের সাথে কথা বললে মেসেজ এই বটে আসবে, অ্যাডমিন বট থেকে উত্তর দিলে ভিজিটরের চ্যাটে যাবে"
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
                  লাইভ চ্যাট যুক্ত আছে
                </ABadge>
                <p className="text-muted-foreground">
                  ভিজিটরের মেসেজ এই বটের অ্যাডমিন চ্যাটে আসবে
                  {liveStatus.linkedChatIdMasked
                    ? ` (${liveStatus.linkedChatIdMasked})`
                    : ""}
                  {liveStatus.linkedViaPairing ? " — পেয়ারিং কোড দিয়ে যুক্ত" : ""}।
                  উত্তর দিতে মেসেজে reply করুন, অথবা{" "}
                  <code className="text-xs">/reply &lt;কোড&gt; &lt;উত্তর&gt;</code> লিখুন।
                  খোলা চ্যাট দেখতে <code className="text-xs">/chats</code>।
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <ABadge tone="warning" dot>
                  লাইভ চ্যাট এখনো যুক্ত হয়নি
                </ABadge>
                <p className="text-muted-foreground">
                  {!liveStatus.hasToken
                    ? "প্রথমে Vercel env-এ TELEGRAM_BOT_TOKEN বসিয়ে redeploy করুন, তারপর নিচের কোড দিয়ে বটটি যুক্ত করুন।"
                    : "নিচের কোড দিয়ে বটটি যুক্ত করুন — ভিজিটর ততক্ষণ মানুষের মোডে সৎ বার্তা দেখবে (\"লাইভ চ্যাট এখনো চালু হয়নি\")।"}
                </p>
              </div>
            )}
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>
                নিচের <b>নতুন কোড তৈরি করুন</b> চাপুন — কোডটি ১৫ মিনিট বৈধ, একবারই
                ব্যবহার করা যায়।
              </li>
              <li>
                Telegram-এ বটকে লিখুন:{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                  /start &lt;কোড&gt;
                </code>
              </li>
              <li>বট “লাইভ চ্যাট যুক্ত হয়েছে” জানালে এই পেজে “যুক্ত আছে” দেখাবে।</li>
            </ol>
            <div className="flex flex-wrap items-center gap-2">
              <AButton
                variant="secondary"
                onClick={() => void createPairing()}
                disabled={pairingBusy || !liveStatus.hasToken}
              >
                <Send className="h-3.5 w-3.5" />
                {pairingBusy ? "তৈরি হচ্ছে…" : "নতুন কোড তৈরি করুন"}
              </AButton>
              {!liveStatus.hasToken && (
                <span className="text-xs text-amber-700">
                  টোকেন ছাড়া কোড তৈরি করা যাবে না — আগে TELEGRAM_BOT_TOKEN বসান।
                </span>
              )}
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
                  কোডটি কোথাও সংরক্ষিত হয় না — এই পেজ বন্ধ করলে আর দেখা যাবে না।
                </p>
              </div>
            )}
            <p className="text-[11px] text-muted-foreground">
              নিরাপত্তা: বটের টোকেন শুধু Vercel env-এ থাকে — এই পেজে বা ডাটাবেজে
              কখনো সংরক্ষিত হয় না। Vercel env-এ TELEGRAM_ADMIN_CHAT_ID বসানো
              থাকলে সেটাই অগ্রাধিকার পায়; পেয়ারিং কোড তাদের জন্য যাদের env-এ
              chat id বসানো নেই।
            </p>
          </div>
        )}
      </APanel>

      <APanel title="Bot settings" subtitle="Saved in app_config — token is never shown in full anywhere else">
        <div className="space-y-5">
          <ASwitch
            checked={!!values.telegram_enabled}
            onChange={(v) => set("telegram_enabled", v)}
            label="Enable bot"
            hint="Turn the Telegram bot integration on or off."
          />
          <AField
            label="Bot token"
            hint="অ্যাডমিন বট (Approve/Reject + নম্বর খোঁজা) চলে শুধু Vercel env-এর TELEGRAM_BOT_TOKEN দিয়ে — এই ফিল্ডের token দিয়ে ওই বট চলে না। এই ফিল্ড শুধু পুরনো অর্ডার-নোটিফিকেশনে ব্যবহৃত হয়।"
          >
            <div className="relative">
              <AInput
                type={showToken ? "text" : "password"}
                value={values.telegram_bot_token || ""}
                onChange={(e) => set("telegram_bot_token", e.target.value)}
                placeholder="123456:ABC-DEF…"
                autoComplete="off"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                aria-label={showToken ? "Hide token" : "Show token"}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </AField>
          <AField label="Channel ID">
            <AInput
              value={values.telegram_channel_id || ""}
              onChange={(e) => set("telegram_channel_id", e.target.value)}
              placeholder="@channel_name"
            />
          </AField>
          <AField label="Admin chat ID" hint="Test messages are sent to this chat.">
            <AInput
              value={values.telegram_admin_chat_id || ""}
              onChange={(e) => set("telegram_admin_chat_id", e.target.value)}
              placeholder="123456789"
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

      <APanel title="Test message" subtitle="Sends a short test message to the admin chat ID above">
        <div className="space-y-3">
          {envTokenMissing && (
            <p className="text-sm font-medium text-amber-700">
              Token missing — set it first (TELEGRAM_BOT_TOKEN in the server environment).
            </p>
          )}
          {!envTokenMissing && !savedToken && (
            <p className="text-sm font-medium text-amber-700">
              No bot token saved above yet — save one first, then test.
            </p>
          )}
          <div>
            <AButton variant="secondary" onClick={() => void sendTest()} disabled={testDisabled}>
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
          <p className="text-[11px] text-muted-foreground">
            In local mode the server function cannot authenticate, so the test will report
            that test messages need the real deployment.
          </p>
        </div>
      </APanel>
    </>
  );
}
