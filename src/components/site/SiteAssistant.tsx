import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Bot, Send, X, Loader2, ShieldCheck, Mic, ImagePlus, User } from "lucide-react";
import {
  useShowSupportTelegram,
  useShowSupportWhatsapp,
  useSupportTelegram,
  useSupportWhatsapp,
} from "@/lib/price";
import { useAuth } from "@/lib/auth";
import {
  ASSISTANT_ACTIONS,
  parseAssistantActions,
  stripPartialMarker,
  type AssistantAction,
} from "@/lib/site-assistant-actions";
import { cleanAssistantText } from "@/lib/chat-clean";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useVoiceReview } from "@/hooks/use-voice-review";
import { VoiceBar } from "@/components/site/VoiceBar";
import { liveToolStatus } from "@/lib/tool-status";
import { uploadChatFile } from "@/lib/chat-uploads";

const ADMIN_HISTORY_KEY = "site-assistant-admin-messages-v1";
const ADMIN_HISTORY_TS_KEY = "site-assistant-admin-messages-ts-v1";
const ADMIN_HISTORY_TTL_MS = 60 * 60 * 1000; // 1 hour of inactivity

function loadAdminHistory(): any[] {
  if (typeof window === "undefined") return [];
  try {
    const ts = Number(window.localStorage.getItem(ADMIN_HISTORY_TS_KEY) ?? 0);
    if (!ts || Date.now() - ts > ADMIN_HISTORY_TTL_MS) {
      window.localStorage.removeItem(ADMIN_HISTORY_KEY);
      window.localStorage.removeItem(ADMIN_HISTORY_TS_KEY);
      return [];
    }
    const raw = window.localStorage.getItem(ADMIN_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((m: any) => typeof m?.role === "string" && Array.isArray(m?.parts))
      : [];
  } catch {
    return [];
  }
}

/** The visitor is asking for a person, not the AI — show the human handover. */
const HUMAN_REQUEST_RE =
  /\b(human|live agent|real person|representative|talk to (a |someone|support))\b|মানুষ|মানব|এজেন্ট|লাইভ এজেন্ট|কাস্টমার কেয়ার|সাপোর্টের লোক|লোকের সাথে/i;

/** Public storefront chat — answers questions about this website only. */
export function SiteAssistant() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const whatsapp = useSupportWhatsapp();
  const telegram = useSupportTelegram();
  const showWhatsapp = useShowSupportWhatsapp();
  const showTelegram = useShowSupportTelegram();

  /**
   * Escalation contacts come ONLY from app_config (support_whatsapp /
   * support_telegram) — never a hardcoded number/handle. When a channel is
   * not configured (or its support_show_* flag is off) there is no URL and
   * its button is hidden instead of linking anywhere fake.
   */
  const whatsappUrl = useMemo(() => {
    if (!showWhatsapp) return null;
    const raw = (whatsapp || "").trim();
    if (!raw) return null;
    if (/^https?:\/\//i.test(raw)) return raw;
    const digits = raw.replace(/\D/g, "");
    return digits ? `https://wa.me/${digits}` : null;
  }, [whatsapp, showWhatsapp]);

  const telegramUrl = useMemo(() => {
    if (!showTelegram) return null;
    const raw = (telegram || "").trim();
    if (!raw) return null;
    if (/^https?:\/\//i.test(raw)) return raw;
    const handle = raw.replace(/^@/, "").trim();
    return handle ? `https://t.me/${handle}` : null;
  }, [telegram, showTelegram]);

  /** Drop escalation buttons whose contact is not configured. */
  const visibleActions = (actions: AssistantAction[]) =>
    actions.filter((a) => {
      if (a.contact === "whatsapp") return whatsappUrl !== null;
      if (a.contact === "telegram") return telegramUrl !== null;
      return true;
    });
  const [notice, setNotice] = useState<string | null>(null);
  // Human handover: the visitor asked for a person, or the AI could not help.
  const [handover, setHandover] = useState(false);

  // ── Live Chat (human mode, v9.3) ──
  // AI/Human toggle: human mode talks to the admin over Telegram — the AI
  // never answers in human mode. Messages are stored in Supabase and the
  // widget polls the server route every 3s (no direct realtime
  // subscription: the live_chat_* tables have no anon read grants by
  // design — guest isolation is enforced server-side in the API route).
  type ChatMode = "ai" | "human";
  type LiveMessage = {
    id: string;
    sender: "visitor" | "admin";
    text: string;
    created_at: string;
  };
  const [mode, setMode] = useState<ChatMode>("ai");
  const [liveMessages, setLiveMessages] = useState<LiveMessage[]>([]);
  const [liveAvailable, setLiveAvailable] = useState<boolean | null>(null);
  const [liveSending, setLiveSending] = useState(false);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  // Guest identity: a random id kept in localStorage. It is NOT an auth
  // identity — the server only uses it to scope a conversation to its
  // own guest (see /api/public/live-chat).
  const [guestId] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      const existing = window.localStorage.getItem("live-chat-guest-id-v1");
      if (existing) return existing;
      const fresh =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `guest-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.localStorage.setItem("live-chat-guest-id-v1", fresh);
      return fresh;
    } catch {
      return `guest-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
  });

  const fetchLive = useCallback(async () => {
    if (!guestId) return;
    try {
      const res = await fetch(`/api/public/live-chat?guest=${encodeURIComponent(guestId)}`);
      const data = (await res.json().catch(() => null)) as {
        liveChatAvailable?: boolean;
        conversationId?: string | null;
        messages?: LiveMessage[];
      } | null;
      if (!data) return;
      setLiveAvailable(data.liveChatAvailable ?? false);
      if (Array.isArray(data.messages)) setLiveMessages(data.messages);
    } catch {
      // Poll failure: keep the last messages; the next tick retries.
    }
  }, [guestId]);

  const sendLive = async (text: string) => {
    if (!guestId || liveSending) return;
    setLiveSending(true);
    setLiveNotice(null);
    try {
      const res = await fetch("/api/public/live-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guestSessionId: guestId, text }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        forwarded?: boolean;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        setLiveNotice(
          data?.message ??
            "মেসেজ পাঠানো যায়নি — আবার চেষ্টা করুন, অথবা WhatsApp-এ যোগাযোগ করুন।",
        );
        if (data?.error === "live_chat_not_configured") setLiveAvailable(false);
        return;
      }
      // Stored but Telegram rejected it: say so honestly, never claim
      // the admin received it.
      if (data.forwarded === false)
        setLiveNotice(
          data.message ?? "মেসেজটি সংরক্ষিত হয়েছে, কিন্তু অ্যাডমিনের কাছে পৌঁছায়নি।",
        );
      await fetchLive();
    } catch {
      setLiveNotice("মেসেজ পাঠানো যায়নি — ইন্টারনেট দেখে আবার চেষ্টা করুন।");
    } finally {
      setLiveSending(false);
    }
  };

  // Admin mode reuses the SAME admin session /admin relies on: no extra password.
  const { isAdmin, session } = useAuth();
  const [adminMode, setAdminMode] = useState(false);
  const token = session?.access_token ?? null;
  const canAdmin = isAdmin && !!token;
  const active = adminMode && canAdmin;

  useEffect(() => {
    if (!canAdmin) setAdminMode(false);
  }, [canAdmin]);

  const transport = useMemo(
    () =>
      active
        ? new DefaultChatTransport({
            api: "/api/admin-assistant",
            headers: { Authorization: `Bearer ${token}` },
          })
        : new DefaultChatTransport({
            api: "/api/public/site-assistant",
            // Signed-in visitors unlock the personal tools (orders, wallet, referrals).
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }),
    [active, token],
  );

  const { messages, sendMessage, status, error, stop } = useChat({
    id: active ? "site-assistant-admin" : "site-assistant",
    transport,
    messages: active ? (loadAdminHistory() as any) : [],
    onError: (e) =>
      setNotice(
        active
          ? `Admin mode request failed: ${e instanceof Error ? e.message : String(e)}`
          : "Our assistant is unavailable right now. Please contact our support team — we reply quickly.",
      ),
  });
  const busy = status === "submitted" || status === "streaming";

  // Admin-mode only: keep the conversation across refreshes for 1 hour.
  useEffect(() => {
    if (!active || typeof window === "undefined" || messages.length === 0) return;
    try {
      window.localStorage.setItem(ADMIN_HISTORY_KEY, JSON.stringify(messages));
      window.localStorage.setItem(ADMIN_HISTORY_TS_KEY, String(Date.now()));
    } catch {}
  }, [active, messages]);

  // Admin-mode only: record → transcribe → review/translate → tick.
  // The confirmed text lands in the box for review; it is never auto-sent.
  const voice = useVoiceReview();
  const voiceActive = voice.state !== "idle";
  const startVoice = () => void voice.start();
  const confirmVoice = () => {
    const text = (voice.selectedText || voice.transcript).trim();
    if (text) setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    voice.reset();
  };
  const discardVoice = () => voice.reset();

  // Watchdog: long bulk admin actions must never go silently quiet.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const t = setTimeout(() => setSlow(true), 25_000);
    return () => clearTimeout(t);
  }, [busy, messages.length]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages, status, liveMessages, mode]);

  // Human mode: poll for admin replies every 3s while the chat is open.
  useEffect(() => {
    if (!open || mode !== "human" || active) return;
    void fetchLive();
    const t = setInterval(() => void fetchLive(), 3000);
    return () => clearInterval(t);
  }, [open, mode, active, fetchLive]);

  useEffect(() => {
    if (open) setTimeout(() => box.current?.focus(), 80);
  }, [open]);

  useEffect(() => {
    if (!busy) box.current?.focus();
  }, [busy]);

  const submit = () => {
    const text = input.trim();
    if (!text || busy || liveSending) return;
    // Human mode: the message goes to the admin over Telegram, never to the AI.
    if (!active && mode === "human") {
      if (voiceActive) voice.reset();
      setInput("");
      void sendLive(text);
      return;
    }
    // "মানুষের সাথে কথা বলতে চাই" — switch to human mode and send the
    // message there instead of making the visitor argue with the AI.
    if (!active && HUMAN_REQUEST_RE.test(text)) {
      setMode("human");
      if (voiceActive) voice.reset();
      setInput("");
      void sendLive(text);
      return;
    }
    if (voiceActive) voice.reset();
    setInput("");
    setNotice(null);
    const files = attached.map((f) => ({ type: "file" as const, url: f.url, mediaType: f.mime }));
    setAttached([]);
    void sendMessage(files.length ? ({ text, files } as any) : { text });
  };

  // Admin mode only: attach an image (e.g. a payment SMS screenshot). Uploads are
  // auto-deleted from storage 1 hour after upload.
  const [attached, setAttached] = useState<{ url: string; mime: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const filePicker = useRef<HTMLInputElement>(null);

  const pickFiles = async (list: FileList | null) => {
    if (!list?.length || !session?.user?.id) return;
    setUploading(true);
    for (const file of Array.from(list)) {
      const { upload, error } = await uploadChatFile(file, session.user.id, "site-admin");
      if (error || !upload) setNotice(`Upload failed (${file.name}): ${error ?? "unknown"}`);
      else setAttached((prev) => [...prev, upload]);
    }
    setUploading(false);
    if (filePicker.current) filePicker.current.value = "";
  };

  const contactHref = (a: AssistantAction): string | null => {
    if (a.contact === "whatsapp") return whatsappUrl;
    if (a.contact === "telegram") return telegramUrl;
    return null;
  };

  const run = (a: AssistantAction) => {
    if (pending) return;
    setPending(a.id);
    setOpen(false);
    void navigate({ to: a.target }).finally(() => setPending(null));
  };

  const ActionCard = ({ actions }: { actions: AssistantAction[] }) => (
    <div className="mt-2 rounded-2xl border border-border/70 bg-card/80 p-2 shadow-sm backdrop-blur">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {actions.map((a) => {
          const Icon = a.icon;
          const loading = pending === a.id;
          const cls =
            "group flex min-h-11 items-center gap-2.5 rounded-xl bg-brand px-3 py-2.5 text-left text-[13px] font-semibold text-brand-foreground shadow-md transition-all hover:brightness-110 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60";
          const inner = (
            <>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary-foreground/15 transition-transform group-hover:scale-105">
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Icon className="h-3.5 w-3.5" />
                )}
              </span>
              <span className="truncate">{a.label}</span>
            </>
          );
          if (a.kind === "external") {
            const href = contactHref(a);
            if (!href) return null;
            return (
              <a
                key={a.id}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={a.label}
                className={cls}
              >
                {inner}
              </a>
            );
          }
          return (
            <button
              key={a.id}
              onClick={() => run(a)}
              disabled={!!pending}
              aria-label={a.label}
              className={cls}
            >
              {inner}
            </button>
          );
        })}
      </div>
    </div>
  );

  const isCheckoutFlow =
    pathname.startsWith("/topup") || pathname.startsWith("/payment");

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Ask our website assistant"
        aria-expanded={open}
        className={`group fixed end-3 z-40 h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-primary to-brand text-primary-foreground shadow-[0_8px_24px_-6px_hsl(var(--primary)/0.65)] ring-1 ring-primary-foreground/20 transition-all duration-300 hover:scale-105 hover:brightness-110 active:scale-95 sm:end-4 sm:flex sm:h-13 sm:w-13 ${
          isCheckoutFlow ? "hidden" : "flex"
        }`}
        style={{ bottom: "calc(env(safe-area-inset-bottom) + 7rem)" }}
      >
        <Bot className="relative h-5 w-5 transition-transform group-hover:rotate-6 sm:h-6 sm:w-6" />
      </button>

      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-end p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-5">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-[2px] animate-in fade-in duration-200"
            onClick={() => setOpen(false)}
          />
          {/* v9.2 — mobile: near-full-screen bottom sheet (100dvh) so the
              chat is usable above the bottom nav; desktop: floating card. */}
          <div className="relative flex h-[calc(100dvh-1.5rem)] w-full max-w-[430px] flex-col overflow-hidden rounded-3xl border border-border/60 bg-card/95 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.55)] backdrop-blur-xl animate-in fade-in slide-in-from-bottom-4 duration-300 sm:h-[78vh]">
            <div className="flex items-center gap-2.5 border-b border-border/60 bg-gradient-to-r from-primary/10 via-card/40 to-transparent px-4 py-3">
              <div className="grid h-9 w-9 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-[0_8px_20px_-10px_hsl(var(--primary)/0.9)]">
                <Bot className="h-4 w-4" />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-1.5 text-[13.5px] font-extrabold tracking-tight">
                  SMFTA SHOP Assistant
                  {!active && (
                    <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
                      {mode === "human" ? "মানুষের সাথে" : "AI সহকারী"}
                    </span>
                  )}
                  {active && (
                    <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
                      Admin mode
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  {active
                    ? "Live changes are audited & verified"
                    : mode === "human"
                      ? "অ্যাডমিনের সাথে সরাসরি কথা বলুন"
                      : "Ask anything about this website"}
                </div>
              </div>
              {!active && (
                <div
                  className="flex shrink-0 rounded-lg border border-border bg-background p-0.5"
                  role="tablist"
                  aria-label="Chat mode"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === "ai"}
                    onClick={() => setMode("ai")}
                    className={`flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-bold transition-colors ${
                      mode === "ai"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Bot className="h-3.5 w-3.5" /> AI
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === "human"}
                    onClick={() => setMode("human")}
                    className={`flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-bold transition-colors ${
                      mode === "human"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <User className="h-3.5 w-3.5" /> মানুষ
                  </button>
                </div>
              )}
              {canAdmin && (
                <button
                  onClick={() => {
                    setNotice(null);
                    setAdminMode((v) => !v);
                  }}
                  aria-label={active ? "Leave admin mode" : "Enter admin mode"}
                  className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted"
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Admin
                </button>
              )}
              <button
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div
              ref={scroller}
              className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4 text-[13.5px] leading-relaxed"
            >
              {messages.length === 0 && mode === "ai" && (
                <div className="animate-in fade-in duration-300 space-y-3">
                  <div className="rounded-2xl border border-border/60 bg-gradient-to-br from-primary/10 via-card to-card p-3.5">
                    <div className="text-[14px] font-extrabold tracking-tight">
                      {active ? "Admin mode is on" : "Hi, welcome to SMFTA SHOP 👋"}
                    </div>
                    <div className="mt-1 text-muted-foreground">
                      {active
                        ? "Tell me what to change — settings, products, orders, prices. Destructive actions ask for your confirmation first, and I verify every change afterwards."
                        : "I can check live prices, packages, offers, your orders and your wallet. What do you need today?"}
                    </div>
                  </div>
                  {!active && (
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        "Free Fire top-up price",
                        "Any offers or discounts?",
                        "Where is my order?",
                        "Payment methods",
                        "মানুষের সাথে কথা বলতে চাই",
                      ].map((q) => (
                        <button
                          key={q}
                          onClick={() =>
                            q === "মানুষের সাথে কথা বলতে চাই"
                              ? setMode("human")
                              : void sendMessage({ text: q })
                          }
                          className="rounded-full border border-border/70 bg-background/80 px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-primary/50 hover:bg-primary/10"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {mode === "ai" && messages.map((m) => {
                const raw = m.parts
                  .map((p) => (p.type === "text" ? p.text : ""))
                  .join("")
                  .trim();
                if (!raw) return null;
                if (m.role === "user") {
                  return (
                    <div
                      key={m.id}
                      className="flex justify-end [animation:chat-rise_260ms_ease-out]"
                    >
                      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-primary-foreground shadow-[0_8px_22px_-14px_hsl(var(--primary)/0.9)]">
                        {raw}
                      </div>
                    </div>
                  );
                }
                const { text, actions } = active
                  ? { text: raw, actions: [] as AssistantAction[] }
                  : parseAssistantActions(raw);
                const clean = cleanAssistantText(stripPartialMarker(text));
                const shownActions = visibleActions(actions);
                if (!clean && shownActions.length === 0) return null;
                return (
                  <div key={m.id} className="[animation:chat-rise_280ms_ease-out]">
                    {clean && (
                      <div className="whitespace-pre-wrap text-foreground/95">{clean}</div>
                    )}
                    {shownActions.length > 0 && <ActionCard actions={shownActions} />}
                  </div>
                );
              })}
              {!active && mode === "human" && (
                <>
                  <div className="rounded-2xl border border-primary/30 bg-primary/5 p-3.5">
                    <div className="text-[14px] font-extrabold tracking-tight">
                      মানুষের সাথে কথা বলছেন 🙋
                    </div>
                    <div className="mt-1 text-muted-foreground">
                      আপনার মেসেজ অ্যাডমিনের Telegram-এ যাবে, অ্যাডমিন উত্তর দিলে এখানেই
                      দেখতে পাবেন। এই মোডে AI উত্তর দেয় না।
                    </div>
                  </div>
                  {liveAvailable === false ? (
                    <div className="animate-in fade-in duration-200 rounded-2xl border border-border/70 bg-muted/50 p-3.5">
                      <div className="text-[14px] font-extrabold tracking-tight">
                        অ্যাডমিনের সাথে লাইভ চ্যাট এখনো চালু হয়নি
                      </div>
                      <div className="mt-1 text-muted-foreground">
                        দুঃখিত — লাইভ চ্যাট এখনো চালু করা হয়নি। WhatsApp-এ লিখুন, আমরা
                        দ্রুত উত্তর দিই।
                      </div>
                      <div className="mt-3">
                        <ActionCard
                          actions={visibleActions([ASSISTANT_ACTIONS.whatsapp])}
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      {liveMessages.length === 0 && (
                        <div className="rounded-2xl border border-border/60 bg-gradient-to-br from-primary/10 via-card to-card p-3.5">
                          <div className="text-[14px] font-extrabold tracking-tight">
                            লিখুন — অ্যাডমিন উত্তর দেবেন 👋
                          </div>
                          <div className="mt-1 text-muted-foreground">
                            অর্ডার, পেমেন্ট বা যেকোনো সমস্যার কথা লিখুন — অ্যাডমিন উত্তর
                            দিলে এখানেই দেখতে পাবেন।
                          </div>
                        </div>
                      )}
                      {liveMessages.map((m) => (
                        <div key={m.id} className="[animation:chat-rise_260ms_ease-out]">
                          {m.sender === "visitor" ? (
                            <div className="flex justify-end">
                              <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-primary-foreground shadow-[0_8px_22px_-14px_hsl(var(--primary)/0.9)]">
                                {m.text}
                              </div>
                            </div>
                          ) : (
                            <div className="whitespace-pre-wrap text-foreground/95">
                              <span className="mb-1 block text-[11px] font-bold text-primary">
                                অ্যাডমিন
                              </span>
                              {m.text}
                            </div>
                          )}
                        </div>
                      ))}
                      {liveNotice && (
                        <div className="rounded-2xl border border-border/70 bg-muted/50 px-3 py-2 text-[13px] text-muted-foreground">
                          {liveNotice}
                        </div>
                      )}
                      {liveSending && <ThinkingIndicator label="পাঠানো হচ্ছে…" />}
                    </>
                  )}
                </>
              )}
              {!active && mode === "ai" && handover && (
                <div className="animate-in fade-in duration-200 rounded-2xl border border-primary/30 bg-primary/5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-[14px] font-extrabold tracking-tight">
                      মানুষের সাহায্য 🙏
                    </div>
                    <button
                      onClick={() => setHandover(false)}
                      aria-label="Close human support options"
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-1 text-muted-foreground">
                    ঠিক আছে — আপনি চাইলে এখনই আমাদের সাপোর্ট টিমের সাথে কথা বলতে পারেন।
                    নিচে যেকোনো একটি মাধ্যম বেছে নিন, অথবা সাপোর্ট টিকিট খুলুন — টিম উত্তর
                    দিলে সেখানেই দেখতে পাবেন।
                  </div>
                  <div className="mt-3">
                    <button
                      onClick={() => {
                        setOpen(false);
                        setHandover(false);
                        void navigate({ to: "/support", hash: "ticket-form" });
                      }}
                      className="w-full rounded-xl bg-primary px-3 py-2.5 text-[13px] font-bold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"
                    >
                      সাপোর্ট টিকিট খুলুন
                    </button>
                  </div>
                  <ActionCard
                    actions={visibleActions([
                      ASSISTANT_ACTIONS.support,
                      ASSISTANT_ACTIONS.whatsapp,
                      ASSISTANT_ACTIONS.telegram,
                    ])}
                  />
                </div>
              )}
              {(notice || error) && mode === "ai" && (
                <div className="animate-in fade-in duration-200">
                  <div className="rounded-2xl border border-border/70 bg-muted/50 px-3 py-2 text-[13px] text-muted-foreground">
                    {notice ??
                      "Our assistant is unavailable right now. Please contact our support team — we reply quickly."}
                  </div>
                  {!active && (
                    <ActionCard
                      actions={visibleActions([
                        ASSISTANT_ACTIONS.support,
                        ASSISTANT_ACTIONS.whatsapp,
                        ASSISTANT_ACTIONS.telegram,
                      ])}
                    />
                  )}
                </div>
              )}
              {busy && mode === "ai" && (
                <div className="space-y-1.5">
                  {active ? (
                    <ThinkingIndicator
                      label={
                        liveToolStatus(messages as any[]) ??
                        (slow ? "Still working…" : "Thinking…")
                      }
                    />
                  ) : (
                    <ThinkingIndicator
                      label={slow ? "Still working on it…" : "Working on it…"}
                    />
                  )}
                  {slow && (
                    <button
                      onClick={() => {
                        stop();
                        setNotice(
                          "Stopped. Any changes already applied are saved and logged — ask me to continue for the rest.",
                        );
                      }}
                      className="rounded-lg border bg-background px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
                    >
                      Stop
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="relative border-t border-border/60 bg-card/80 p-3 backdrop-blur">
              {active && (
                <VoiceBar
                  state={voice.state}
                  transcript={voice.transcript}
                  selectedText={voice.selectedText}
                  error={voice.error}
                  onStop={() => void voice.stop()}
                  onConfirm={confirmVoice}
                  onDiscard={discardVoice}
                />
              )}
              <div className="flex items-end gap-2">
              {active && attached.length > 0 && (
                <div className="absolute inset-x-3 bottom-[calc(100%-4px)] flex flex-wrap gap-1.5">
                  {attached.map((f) => (
                    <span
                      key={f.url}
                      className="inline-flex max-w-[160px] items-center gap-1 truncate rounded-full border border-border/70 bg-background/90 px-2 py-0.5 text-[11px] font-semibold"
                    >
                      {f.name}
                      <button
                        type="button"
                        onClick={() => setAttached((prev) => prev.filter((x) => x.url !== f.url))}
                        aria-label="Remove attachment"
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {active && (
                <>
                  <input
                    ref={filePicker}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => void pickFiles(e.target.files)}
                  />
                  <button
                    type="button"
                    onClick={() => filePicker.current?.click()}
                    disabled={busy || uploading}
                    aria-label="Attach image"
                    title="Attach an image (auto-deleted after 1 hour)"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-border/70 bg-background/80 text-foreground transition-all hover:bg-muted active:scale-95 disabled:opacity-40"
                  >
                    {uploading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ImagePlus className="h-4 w-4" />
                    )}
                  </button>
                </>
              )}
               {active && <button
                  type="button"
                   onClick={voice.state === "recording" ? () => void voice.stop() : startVoice}
                  disabled={busy || voice.state === "transcribing"}
                  aria-label="Voice input"
                  title="ভয়েস ইনপুট — পাঠানোর আগে রিভিউ করুন"
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-border/70 transition-all active:scale-95 disabled:opacity-40 ${
                    voice.state === "recording"
                      ? "animate-pulse bg-red-500 text-white"
                      : "bg-background/80 text-foreground hover:bg-muted"
                  }`}
                >
                  <Mic className="h-4 w-4" />
                 </button>}
              <textarea
                ref={box}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
                rows={1}
                placeholder={
                  active
                    ? "Tell me what to change on the site…"
                    : mode === "human"
                      ? "অ্যাডমিনকে লিখুন… (উত্তর Telegram থেকে আসবে)"
                      : "Ask about services, prices, payment…"
                }
                className="max-h-28 flex-1 resize-none rounded-2xl border border-border/70 bg-background/80 px-3.5 py-2.5 text-[13.5px] outline-none transition-shadow placeholder:text-muted-foreground/70 focus:border-primary/40 focus:ring-2 focus:ring-primary/25"
              />
              <button
                onClick={submit}
                disabled={busy || liveSending || !input.trim()}
                aria-label="Send message"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-[0_10px_24px_-14px_hsl(var(--primary)/0.9)] transition-all hover:brightness-110 active:scale-95 disabled:opacity-40 disabled:shadow-none"
              >
                {busy || liveSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
