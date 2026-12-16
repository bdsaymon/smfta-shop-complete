import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Send,
  X,
  Loader2,
  CheckCircle2,
  Headphones,
  MessageCircle,
  AlertCircle,
  Sparkles,
  RotateCcw,
} from "lucide-react";
import {
  useBrandLogo,
  useShowSupportTelegram,
  useShowSupportWhatsapp,
  useSupportTelegram,
  useSupportWhatsapp,
} from "@/lib/price";
import { apiUrl } from "@/lib/api-url";
import { useAuth } from "@/lib/auth";
import {
  parseAssistantActions,
  stripPartialMarker,
  type AssistantAction,
} from "@/lib/site-assistant-actions";
import { sanitizeWebsiteAssistantActions } from "@/lib/site-ai-guard";
import { cleanAssistantText } from "@/lib/chat-clean";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { JineShopMark } from "@/components/site/product-art";

/**
 * SMFTA SHOP Customer Support AI — official storefront AI support widget.
 * Uses SMFTA SHOP branding and logo, troubleshoots customer issues using live
 * store knowledge, and provides an in-chat Admin Contact Escalation Form
 * (WhatsApp required, Telegram username optional) when an issue requires Admin help.
 */
export function SiteAssistant() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Admin Escalation Form state
  const [escalationOpen, setEscalationOpen] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [telegramUsername, setTelegramUsername] = useState("");
  const [issueDetails, setIssueDetails] = useState("");
  const [escalating, setEscalating] = useState(false);
  const [escalationError, setEscalationError] = useState<string | null>(null);
  const [escalationSuccess, setEscalationSuccess] = useState<{
    ticketId: string;
    message: string;
  } | null>(null);

  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const brandLogo = useBrandLogo();
  const whatsapp = useSupportWhatsapp();
  const telegram = useSupportTelegram();
  const showWhatsapp = useShowSupportWhatsapp();
  const showTelegram = useShowSupportTelegram();
  const { session, profile } = useAuth();
  const token = session?.access_token ?? null;

  useEffect(() => {
    if (profile?.phone && !whatsappNumber) {
      setWhatsappNumber(String(profile.phone));
    }
  }, [profile?.phone, whatsappNumber]);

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

  const visibleActions = (actions: AssistantAction[]) =>
    actions.filter((a) => {
      if (a.contact === "whatsapp") return whatsappUrl !== null;
      if (a.contact === "telegram") return telegramUrl !== null;
      return true;
    });

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: apiUrl("/api/public/site-assistant"),
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }),
    [token],
  );

  const { messages, setMessages, sendMessage, status, error } = useChat({
    id: "smfta-site-assistant",
    transport,
    messages: [],
    onError: () =>
      setNotice(
        "এখন সংযোগে সাময়িক সমস্যা হচ্ছে। আপনি নিচের ফর্মের মাধ্যমে সরাসরি অ্যাডমিনের কাছে আপনার সমস্যাটি পাঠাতে পারেন।",
      ),
  });
  const busy = status === "submitted" || status === "streaming";

  const resetChat = () => {
    setMessages([]);
    setNotice(null);
    setEscalationOpen(false);
    setEscalationSuccess(null);
    setEscalationError(null);
  };

  const lastMsgCountRef = useRef(0);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const isNewMessage = messages.length !== lastMsgCountRef.current;
    lastMsgCountRef.current = messages.length;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (isNewMessage || escalationOpen || escalationSuccess || distanceFromBottom < 80) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, escalationOpen, escalationSuccess]);

  useEffect(() => {
    if (open) setTimeout(() => box.current?.focus(), 80);
  }, [open]);

  useEffect(() => {
    const onOpenEvent = () => setOpen(true);
    window.addEventListener("smfta:open-ai-support", onOpenEvent);
    return () => window.removeEventListener("smfta:open-ai-support", onOpenEvent);
  }, []);

  const openEscalationForm = (prefillIssue?: string) => {
    setEscalationError(null);
    setEscalationSuccess(null);
    if (prefillIssue && !issueDetails.trim()) {
      setIssueDetails(prefillIssue);
    } else if (!issueDetails.trim()) {
      const lastUserMsg = [...messages]
        .reverse()
        .find((m) => m.role === "user")
        ?.parts?.map((p) => (p.type === "text" ? p.text : ""))
        .join("")
        .trim();
      if (lastUserMsg) setIssueDetails(lastUserMsg);
    }
    setEscalationOpen(true);
  };

  const submit = () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    setNotice(null);
    void sendMessage({ text });
  };

  const handleEscalationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanWa = whatsappNumber.trim();
    if (!cleanWa || cleanWa.replace(/\D/g, "").length < 6) {
      setEscalationError("অনুগ্রহ করে একটি সঠিক WhatsApp নম্বর দিন (আবশ্যিক)।");
      return;
    }
    setEscalating(true);
    setEscalationError(null);
    try {
      const conversationPayload = messages
        .map((m) => ({
          role: m.role,
          text: m.parts
            .map((p) => (p.type === "text" ? p.text : ""))
            .join("")
            .trim(),
        }))
        .filter((m) => m.text.length > 0);

      const res = await fetch(apiUrl("/api/public/support-escalation"), {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          whatsappNumber: cleanWa,
          telegramUsername: telegramUsername.trim() || null,
          issue:
            issueDetails.trim() ||
            conversationPayload
              .filter((m) => m.role === "user")
              .map((m) => m.text)
              .slice(-2)
              .join(" | ") ||
            "কাস্টমার সাপোর্ট অনুরোধ",
          conversation: conversationPayload,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        ticketId?: string;
        message?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        setEscalationError(
          data?.message || "অনুরোধ পাঠাতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।",
        );
        return;
      }
      setEscalationOpen(false);
      setEscalationSuccess({
        ticketId: data.ticketId || "",
        message:
          data.message ||
          "আপনার অনুরোধ সফলভাবে অ্যাডমিনের কাছে পাঠানো হয়েছে। অ্যাডমিন শীঘ্রই আপনার সাথে যোগাযোগ করবেন। অনুগ্রহ করে অপেক্ষা করুন।",
      });
    } catch {
      setEscalationError("নেটওয়ার্ক সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।");
    } finally {
      setEscalating(false);
    }
  };

  const contactHref = (a: AssistantAction): string | null => {
    if (a.contact === "whatsapp") return whatsappUrl;
    if (a.contact === "telegram") return telegramUrl;
    return null;
  };

  const run = (a: AssistantAction) => {
    if (a.kind === "escalate" || a.id === "escalate_admin") {
      openEscalationForm();
      return;
    }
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
              type="button"
              onClick={() => run(a)}
              disabled={!!pending}
              aria-label={a.label}
              data-testid={`assistant-action-${a.id}`}
              className={cls}
            >
              {inner}
            </button>
          );
        })}
      </div>
    </div>
  );

  const BrandAvatar = ({ size = "md" }: { size?: "sm" | "md" }) => {
    const dim = size === "sm" ? "h-6 w-6" : "h-9 w-9";
    return (
      <div
        className={`grid ${dim} shrink-0 place-items-center overflow-hidden rounded-2xl bg-primary text-primary-foreground shadow-[0_8px_20px_-10px_hsl(var(--primary)/0.9)] ring-1 ring-white/20`}
      >
        {brandLogo ? (
          <img src={brandLogo} alt="SMFTA SHOP" className="h-full w-full object-cover" />
        ) : (
          <JineShopMark className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
        )}
      </div>
    );
  };

  const isCheckoutFlow = pathname.startsWith("/topup") || pathname.startsWith("/payment");

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="SMFTA SHOP AI Support"
        aria-expanded={open}
        data-testid="smfta-ai-support-trigger"
        className={`group fixed end-3 z-50 h-9 w-9 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#ED1C24] via-[#DC2626] to-[#B91C1C] px-0 text-white shadow-[0_6px_18px_-6px_rgba(237,28,36,0.65)] ring-2 ring-white/90 transition-transform duration-150 hover:scale-105 hover:brightness-110 active:scale-95 sm:end-4 sm:flex sm:h-9 sm:w-auto sm:px-3 ${
          isCheckoutFlow ? "hidden" : "inline-flex"
        }`}
        style={{ bottom: "calc(env(safe-area-inset-bottom) + 4.75rem)" }}
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-white transition-transform group-hover:rotate-12" />
        <span className="hidden whitespace-nowrap text-[11.5px] font-bold tracking-tight sm:inline">
          AI হেল্প
        </span>
      </button>

      {open && (
        <div className="pointer-events-none fixed inset-0 z-[70] flex items-end justify-end p-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-4">
          <div
            className="pointer-events-auto absolute inset-0 bg-black/25 sm:bg-transparent"
            onClick={() => setOpen(false)}
          />
          <div
            data-testid="smfta-ai-support-modal"
            className="pointer-events-auto relative flex h-[min(420px,58dvh)] w-[calc(100vw-1.5rem)] max-w-[320px] flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_18px_44px_-16px_rgba(15,23,42,0.4)] sm:h-[min(445px,60vh)] sm:max-w-[340px]"
          >
            {/* Compact SMFTA SHOP Navy Header */}
            <div className="flex shrink-0 items-center gap-2 bg-gradient-to-r from-[#1E1B4B] via-[#272361] to-[#1E1B4B] px-3 py-2.5 text-white">
              <BrandAvatar size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[12.5px] font-black tracking-tight">
                  <span className="truncate">SMFTA SHOP AI</span>
                </div>
                <div className="truncate text-[10px] font-medium text-indigo-200">
                  Muse AI, টপ-আপ ও অর্ডার সহায়তা
                </div>
              </div>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={resetChat}
                  aria-label="নতুন চ্যাট"
                  title="নতুন চ্যাট শুরু করুন"
                  className="grid h-6.5 w-6.5 shrink-0 place-items-center rounded-lg bg-white/10 text-white transition hover:bg-white/20"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => openEscalationForm()}
                data-testid="open-escalation-form-btn"
                className="flex h-6.5 shrink-0 items-center gap-1 rounded-lg bg-[#ED1C24] px-2 text-[10px] font-bold text-white transition hover:bg-[#DC2626]"
                title="অ্যাডমিনের সাথে যোগাযোগ করুন"
              >
                <Headphones className="h-3 w-3" />
                <span>অ্যাডমিন</span>
              </button>
              <button
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
                className="grid h-6.5 w-6.5 shrink-0 place-items-center rounded-lg text-indigo-200 transition hover:bg-white/15 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div
              ref={scroller}
              className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden bg-[#F9FAFB] px-3 py-2.5 text-[12px] leading-relaxed"
            >
              {messages.length === 0 && (
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-[#E5E7EB] bg-white p-2.5">
                    <div className="flex items-center gap-1.5 text-[12px] font-black tracking-tight text-[#1E1B4B]">
                      <Sparkles className="h-3.5 w-3.5 text-[#ED1C24]" />
                      <span>SMFTA SHOP AI সাপোর্ট</span>
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[#4B5563]">
                      Muse AI, AI সাবস্ক্রিপশন, গেম টপ-আপ বা অর্ডার নিয়ে প্রশ্ন করুন।
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      "Muse AI প্যাকেজ ও দাম",
                      "AI সাবস্ক্রিপশন দাম",
                      "Free Fire ডায়মন্ড দাম",
                      "অর্ডারে সমস্যা",
                    ].map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void sendMessage({ text: q })}
                        className="rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-left text-[10.5px] font-semibold text-[#1E1B4B] transition hover:border-[#4F46E5] hover:bg-[#EEF2FF]"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m, idx) => {
                const raw = m.parts
                  .map((p) => (p.type === "text" ? p.text : ""))
                  .join("")
                  .trim();
                if (!raw) return null;
                if (m.role === "user") {
                  return (
                    <div
                      key={m.id}
                      className="flex min-w-0 justify-end"
                    >
                      <div className="min-w-0 max-w-[84%] whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-2xl rounded-br-md bg-primary px-3 py-2 text-[12.5px] text-primary-foreground shadow-sm">
                        {raw}
                      </div>
                    </div>
                  );
                }
                let precedingUserText = "";
                for (let i = idx - 1; i >= 0; i--) {
                  if (messages[i]?.role === "user") {
                    precedingUserText = messages[i].parts
                      .map((p) => (p.type === "text" ? p.text : ""))
                      .join(" ")
                      .trim();
                    break;
                  }
                }
                const { text, actions } = parseAssistantActions(raw);
                const clean = cleanAssistantText(stripPartialMarker(text));
                const shownActions = visibleActions(
                  sanitizeWebsiteAssistantActions(actions, precedingUserText),
                );
                if (!clean && shownActions.length === 0) return null;
                return (
                  <div key={m.id} className="min-w-0">
                    <div className="mb-1 flex items-center gap-1.5">
                      <BrandAvatar size="sm" />
                      <span className="text-[10.5px] font-bold text-foreground/80">
                        SMFTA SHOP AI
                      </span>
                    </div>
                    {clean && (
                      <div
                        data-testid="smfta-ai-reply"
                        className="min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-2xl rounded-tl-md border border-border/60 bg-muted/40 px-3 py-2 text-[12.5px] text-foreground/95"
                      >
                        {clean}
                      </div>
                    )}
                    {shownActions.length > 0 && <ActionCard actions={shownActions} />}
                  </div>
                );
              })}

              {/* In-Chat Admin Escalation Contact Form (WhatsApp required, Telegram optional) */}
              {escalationOpen && (
                <form
                  onSubmit={handleEscalationSubmit}
                  data-testid="admin-escalation-form"
                  className="animate-in fade-in duration-200 space-y-2.5 rounded-xl border border-primary/35 bg-primary/5 p-3 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[12.5px] font-extrabold tracking-tight text-foreground">
                        অ্যাডমিনের সাথে যোগাযোগ করুন
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        আপনার WhatsApp নম্বর দিন — অ্যাডমিন সরাসরি আপনার সাথে যোগাযোগ করবেন।
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEscalationOpen(false)}
                      aria-label="Close escalation form"
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {escalationError && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 text-[11.5px] font-semibold text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{escalationError}</span>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-foreground">
                        WhatsApp নম্বর <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        value={whatsappNumber}
                        onChange={(e) => setWhatsappNumber(e.target.value)}
                        placeholder="যেমন: 017XXXXXXXX"
                        data-testid="escalation-whatsapp-input"
                        className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-[12px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-foreground">
                        Telegram ইউজারনেম <span className="text-muted-foreground">(ঐচ্ছিক)</span>
                      </label>
                      <input
                        type="text"
                        value={telegramUsername}
                        onChange={(e) => setTelegramUsername(e.target.value)}
                        placeholder="যেমন: @username (ঐচ্ছিক)"
                        data-testid="escalation-telegram-input"
                        className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-[12px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-foreground">
                        সমস্যার সংক্ষিপ্ত বিবরণ
                      </label>
                      <textarea
                        rows={2}
                        value={issueDetails}
                        onChange={(e) => setIssueDetails(e.target.value)}
                        placeholder="অর্ডার আইডি, পেমেন্ট TrxID বা সমস্যার কথা লিখুন..."
                        data-testid="escalation-issue-input"
                        className="w-full resize-none rounded-lg border border-border bg-background px-2.5 py-1.5 text-[12px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={escalating}
                    data-testid="escalation-submit-btn"
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-bold text-primary-foreground shadow-sm transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
                  >
                    {escalating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>পাঠানো হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>অ্যাডমিনের কাছে পাঠান</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* Escalation Confirmation Banner */}
              {escalationSuccess && (
                <div
                  data-testid="escalation-success-card"
                  className="animate-in fade-in duration-200 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-foreground"
                >
                  <div className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>অনুরোধ অ্যাডমিনের কাছে পাঠানো হয়েছে</span>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-foreground/90">
                    {escalationSuccess.message}
                  </p>
                </div>
              )}

              {(notice || error) && (
                <div className="rounded-xl border border-border/70 bg-muted/50 px-3 py-2 text-[12px] text-muted-foreground">
                  {notice ??
                    "এই মুহূর্তে সংযোগে সাময়িক সমস্যা হচ্ছে। অনুগ্রহ করে একটু পর আবার চেষ্টা করুন অথবা উপরের অ্যাডমিন বাটন থেকে যোগাযোগ করুন।"}
                </div>
              )}

              {busy && <ThinkingIndicator label="SMFTA SHOP AI উত্তর লিখছে…" />}
            </div>

            <div className="relative shrink-0 border-t border-[#E5E7EB] bg-white p-2.5">
              <div className="flex items-end gap-1.5">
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
                  placeholder="আপনার প্রশ্ন লিখুন…"
                  data-testid="smfta-ai-input"
                  className="max-h-20 flex-1 resize-none rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] px-3 py-2 text-[12.5px] text-[#111827] outline-none transition placeholder:text-[#9CA3AF] focus:border-[#4F46E5] focus:bg-white focus:ring-2 focus:ring-[#4F46E5]/15"
                />
                <button
                  onClick={submit}
                  disabled={busy || !input.trim()}
                  aria-label="Send message"
                  data-testid="smfta-ai-send-btn"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#1E1B4B] text-white transition hover:bg-[#312E81] active:scale-95 disabled:opacity-40"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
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
