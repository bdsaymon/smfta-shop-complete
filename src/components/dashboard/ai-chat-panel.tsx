import { toast } from "sonner";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Send,
  Sparkles,
  Loader2,
  Wrench,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Paperclip,
  X,
  ImageIcon,
  Mic,
  ShieldCheck,
} from "lucide-react";
import { useLang } from "@/lib/lang";
import { supabase } from "@/lib/db";
import { cleanAssistantText } from "@/lib/chat-clean";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useVoiceInput } from "@/hooks/use-voice-input";
import { liveToolStatus } from "@/lib/tool-status";
import { uploadChatFile } from "@/lib/chat-uploads";
import { listAiProviders } from "@/lib/ai-discovery.functions";

const STORAGE_KEY = "smfta-admin-ai-chat-messages-v3";
const CHAT_ID_STORAGE = "smfta-admin-ai-chat-id-v2";
const SELECTED_KEY_STORAGE = "smfta-admin-ai-selected-key-id-v5";
const STORAGE_TS_KEY = "smfta-admin-ai-chat-messages-ts-v3";
const HISTORY_TTL_MS = 60 * 60 * 1000;

type ProviderKind = "google" | "openai" | "anthropic" | "xai" | "groq" | "mistral" | "custom";
type SavedKey = {
  id: string;
  label: string;
  ai_scope: "admin" | "website";
  provider_kind: ProviderKind;
  default_model: string | null;
  active_model?: string | null;
  is_active: boolean;
  chain_status?: string;
};

function loadMessages(currentWelcome?: UIMessage): UIMessage[] | null {
  if (typeof window === "undefined") return null;
  try {
    const ts = Number(window.localStorage.getItem(STORAGE_TS_KEY) ?? 0);
    if (!ts || Date.now() - ts > HISTORY_TTL_MS) {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(STORAGE_TS_KEY);
      return null;
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.length) return null;
    const cleaned = parsed
      .filter((message: any) => typeof message?.role === "string" && Array.isArray(message?.parts))
      .map((message: any) => {
        const source = currentWelcome && message?.id === "welcome" ? currentWelcome : message;
        return {
          ...source,
          parts: source.parts.filter((part: any) => {
            if (typeof part?.type === "string" && part.type.startsWith("tool-")) {
              return part.state === "output-available";
            }
            return part?.type !== "step-start";
          }),
        };
      })
      .filter((message: any) => message.parts.length > 0);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
    return cleaned.length ? cleaned : null;
  } catch {
    return null;
  }
}

function getInitialChatId() {
  if (typeof window === "undefined") return "admin-assistant";
  const existing = window.localStorage.getItem(CHAT_ID_STORAGE);
  if (existing) return existing;
  const next = crypto.randomUUID();
  window.localStorage.setItem(CHAT_ID_STORAGE, next);
  return next;
}

export function AiChatPanel({ compact = false }: { compact?: boolean }) {
  const { lang, t } = useLang();
  const navigate = useNavigate();
  const listProvidersFn = useServerFn(listAiProviders);
  const [chatId, setChatId] = useState(getInitialChatId);
  const [input, setInput] = useState("");
  const [savedKeys, setSavedKeys] = useState<SavedKey[]>([]);
  const [selectedKeyId, setSelectedKeyId] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(SELECTED_KEY_STORAGE) || "";
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const navigatedRef = useRef<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hydratedRef = useRef(false);
  const stickToBottomRef = useRef(true);
  const [pending, setPending] = useState<
    { url: string; mime: string; name: string; storagePath: string }[]
  >([]);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(SELECTED_KEY_STORAGE, selectedKeyId);
  }, [selectedKeyId]);

  useEffect(() => {
    (async () => {
      try {
        // Strictly fetch ONLY Admin AI providers — isolated from Website AI.
        const list = (await listProvidersFn({ data: { scope: "admin" } })) as SavedKey[];
        const activeKeys = (list ?? []).filter((k) => k.is_active && k.ai_scope === "admin");
        setSavedKeys(activeKeys);
        if (!activeKeys.some((k) => k.id === selectedKeyId)) {
          setSelectedKeyId(activeKeys[0]?.id ?? "");
        }
      } catch {
        setSavedKeys([]);
      }
    })();
  }, [listProvidersFn]);

  const providerOptions: SavedKey[] = savedKeys;
  const activeKey = providerOptions.find((k) => k.id === selectedKeyId) ?? null;

  const welcome: UIMessage = {
    id: "welcome",
    role: "assistant",
    parts: [
      {
        type: "text",
        text:
          lang === "bn"
            ? 'নমস্কার! আমি SMFTA SHOP-এর আলাদা Admin AI সহকারী। আমি অনুমোদিত সব Admin কাজ পরিচালনা করতে পারি:\n\n• Product ও Category তৈরি, আপডেট ও ব্যবস্থাপনা\n• Order ও User তথ্য দেখা এবং স্ট্যাটাস পরিচালনা\n• Settings ও Store Configuration আপডেট\n• Admin Panel-এর Custom ও অন্যান্য AI Provider Scan ও Test করা\n• গুরুত্বপূর্ণ বা ঝুঁকিপূর্ণ পরিবর্তনের আগে আপনার Confirmation নেওয়া\n• Website AI-এর Configuration ও Data সম্পূর্ণ আলাদা ও সুরক্ষিত রাখা\n\nবাংলা বা English — যেভাবে ইচ্ছা নির্দেশ দিন।'
            : 'Hi! I am the dedicated SMFTA SHOP Admin AI assistant. I can manage authorized Admin Panel operations:\n\n• Products & Categories management\n• Orders & Users management\n• Store Settings & Configuration\n• Scan & Test Custom and Admin Panel AI Providers\n• Request your confirmation before risky or destructive actions\n• Keep Website AI providers and data strictly isolated\n\nAsk in Bangla or English.',
      },
    ],
  };

  const { messages, sendMessage, status, error, setMessages } = useChat({
    id: chatId,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      prepareSendMessagesRequest: ({ messages, body }) => ({
        body: {
          ...(body ?? {}),
          messages: messages.slice(-8),
          chatId,
          lang,
          selectedKeyId: activeKey?.id || undefined,
        },
      }),
      headers: async (): Promise<Record<string, string>> => {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        return token ? { Authorization: `Bearer ${token}` } : {};
      },
      body: () => ({
        chatId,
        lang,
        selectedKeyId: activeKey?.id || undefined,
      }),
    }),
    messages: loadMessages(welcome) ?? [welcome],
    onError: (err) => {
      console.error("[admin-ai-chat]", err);
    },
  });

  const ensureChat = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user?.id;
    if (!uid) return null;
    return { chatId, uid };
  }, [chatId]);

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    (async () => {
      try {
        const ensured = await ensureChat();
        if (!ensured) return;
        const { data: authData } = await supabase.auth.getSession();
        const token = authData.session?.access_token;
        const res = await fetch(`/api/chat?chatId=${encodeURIComponent(ensured.chatId)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          const dbMessages = Array.isArray(data?.messages)
            ? data.messages.filter(
                (message: any) =>
                  typeof message?.role === "string" && Array.isArray(message?.parts),
              )
            : [];
          if (dbMessages.length) setMessages(dbMessages);
        }
      } catch {
        // fallback to localStorage messages
      }
    })();
  }, [ensureChat, setMessages]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
      window.localStorage.setItem(STORAGE_TS_KEY, String(Date.now()));
    } catch {}
  }, [messages]);

  useEffect(() => {
    for (const m of messages) {
      for (const part of m.parts as any[]) {
        if (
          part?.type === "tool-navigate_to" &&
          part?.state === "output-available" &&
          part?.output?.path
        ) {
          const key = `${m.id}:${part.toolCallId ?? part.output.path}`;
          if (navigatedRef.current.has(key)) continue;
          navigatedRef.current.add(key);
          const path = part.output.path as string;
          setTimeout(() => {
            navigate({ to: path as any }).catch(() => {});
          }, 300);
        }
      }
    }
  }, [messages, navigate]);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distance < 80;
  }, []);

  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  const busy = status === "submitted" || status === "streaming";

  const voice = useVoiceInput(
    (text) => setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text)),
    lang === "bn" ? "bn-BD" : "en-US",
  );

  const submit = () => {
    const text = input.trim();
    if ((!text && pending.length === 0) || busy) return;
    if (!activeKey) {
      toast.error(
        t(
          "কোনো Admin AI Provider নেই। আগে /admin/ai-settings → Admin AI Providers ট্যাব থেকে Provider যোগ করো।",
          "No Admin AI Provider configured yet. Add one in /admin/ai-settings → Admin AI Providers first.",
        ),
      );
      return;
    }
    setInput("");
    const files = pending.map((p) => ({
      type: "file" as const,
      mediaType: p.mime,
      url: p.url,
      filename: p.name,
    }));
    setPending([]);
    if (files.length && text)
      sendMessage({ role: "user", parts: [...files, { type: "text", text }] } as any);
    else if (files.length) sendMessage({ role: "user", parts: files } as any);
    else sendMessage({ text });
  };

  const onPickFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setUploading(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const uid = sess.session?.user?.id;
      if (!uid) {
        toast.error("Login প্রয়োজন — আগে sign in করো।");
        return;
      }
      const ensured = await ensureChat();
      if (!ensured) {
        toast.error("Chat save failed — login আবার check করো।");
        return;
      }
      const uploaded: typeof pending = [];
      for (const file of Array.from(list)) {
        const { upload, error } = await uploadChatFile(file, uid, ensured.chatId);
        if (error || !upload) {
          toast.error(`Upload failed (${file.name}): ${error ?? "unknown error"}`);
          continue;
        }
        uploaded.push(upload);
      }
      setPending((p) => [...p, ...uploaded]);
    } catch (e: any) {
      console.error("[upload:catch]", e);
      toast.error(`Upload error: ${e?.message ?? String(e)}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const clearChat = () => {
    const next = crypto.randomUUID();
    setChatId(next);
    hydratedRef.current = false;
    try {
      window.localStorage.setItem(CHAT_ID_STORAGE, next);
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(STORAGE_TS_KEY);
    } catch {}
    setMessages([welcome]);
  };

  return (
    <div
      className={`flex flex-col ${compact ? "h-[560px]" : "h-[calc(100vh-14rem)] min-h-[520px]"}`}
    >
      <div className="hairline flex flex-wrap items-center justify-between gap-2 border-b border-white/40 px-3 py-1.5 text-[11px] text-muted-foreground dark:border-white/10">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
            <ShieldCheck className="h-3 w-3" /> Admin AI
          </span>
          <select
            value={selectedKeyId}
            onChange={(e) => setSelectedKeyId(e.target.value)}
            className="rounded-full border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground shadow-sm outline-none hover:bg-muted dark:bg-white/10"
          >
            {providerOptions.length ? (
              providerOptions.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))
            ) : (
              <option value="">{t("কোনো Admin AI Provider নেই", "No Admin AI Provider")}</option>
            )}
          </select>
          <button
            type="button"
            onClick={() => navigate({ to: "/admin/ai-settings" as any }).catch(() => {})}
            title={t("Admin AI Provider পরিচালনা", "Manage Admin AI Providers")}
            className="rounded-full border border-border bg-background px-2 py-1 text-foreground shadow-sm hover:bg-muted dark:bg-white/10 dark:hover:bg-white/20"
          >
            ⚙️
          </button>
        </div>
        <button
          type="button"
          onClick={clearChat}
          className="flex items-center gap-1 rounded-full px-2 py-1 hover:bg-white/60 dark:hover:bg-white/10"
        >
          <Trash2 className="h-3 w-3" /> {t("নতুন চ্যাট", "New chat")}
        </button>
      </div>
      <div className="px-3 py-1 text-[10px] text-muted-foreground">
        {activeKey
          ? `Admin AI · ${activeKey.label} · model: ${activeKey.active_model ?? activeKey.default_model ?? "auto"}`
          : t(
              "কোনো Admin AI Provider সেভ করা নেই — AI Settings → Admin AI Providers ট্যাবে গিয়ে Provider যোগ করুন (Website AI আলাদা থাকবে)।",
              "No Admin AI Provider saved yet — add one in AI Settings → Admin AI Providers (isolated from Website AI).",
            )}
      </div>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex-1 space-y-3 overflow-y-auto p-3 md:p-4"
      >
        {messages.map((m) => (
          <MessageBubble key={m.id} m={m} />
        ))}
        {busy && (
          <ThinkingIndicator
            label={
              liveToolStatus(messages as any[], lang === "bn") ?? t("ভাবছি…", "Thinking…")
            }
          />
        )}
        {error && (
          <div className="hairline flex items-start gap-2 rounded-2xl bg-red-50/80 p-3 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error.message}</span>
          </div>
        )}
      </div>

      <div className="hairline flex items-end gap-2 border-t border-white/40 bg-white/40 p-2 dark:border-white/10 dark:bg-white/5">
        {pending.length > 0 && (
          <div className="absolute -mt-14 flex gap-1.5">
            {pending.map((p, i) => (
              <div key={i} className="relative">
                {p.mime.startsWith("image/") ? (
                  <img
                    src={p.url}
                    className="h-12 w-12 rounded-lg object-cover ring-1 ring-white/60"
                    alt={p.name}
                  />
                ) : (
                  <div className="grid h-12 w-12 place-items-center rounded-lg bg-white/80 text-[10px] font-medium dark:bg-white/10">
                    <ImageIcon className="h-4 w-4" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setPending((prev) => prev.filter((_, idx) => idx !== i))}
                  className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-black/70 text-white"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,application/pdf,.txt,.md,.json,.csv"
          className="hidden"
          onChange={(e) => onPickFiles(e.target.files)}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || busy}
          title={t("ছবি/ফাইল যোগ করুন", "Attach image/file")}
          className="grid h-[42px] w-[42px] place-items-center rounded-2xl bg-white/70 hover:bg-white disabled:opacity-40 dark:bg-white/10"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={voice.toggle}
          disabled={busy || !voice.supported}
          title={
            voice.supported
              ? t("ভয়েস ইনপুট (রিভিউ করে পাঠান)", "Voice input (review before sending)")
              : t("এই ব্রাউজারে ভয়েস সাপোর্ট নেই", "Voice input not supported in this browser")
          }
          aria-label={t("ভয়েস ইনপুট", "Voice input")}
          className={`grid h-[42px] w-[42px] place-items-center rounded-2xl disabled:opacity-40 ${
            voice.listening
              ? "animate-pulse bg-red-500 text-white"
              : "bg-white/70 hover:bg-white dark:bg-white/10"
          }`}
        >
          <Mic className="h-4 w-4" />
        </button>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === " " || e.code === "Space" || e.key === "Spacebar") return;
            if ((e as any).nativeEvent?.isComposing || (e as any).keyCode === 229) return;
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          placeholder={t(
            "যেমন: “সব custom provider scan ও test করো” বা “অর্ডার স্ট্যাটাস দেখাও”",
            "e.g. “Scan and test custom providers” or “Show latest orders”",
          )}
          className="hairline max-h-40 min-h-[42px] flex-1 resize-none rounded-2xl bg-white/80 px-3.5 py-2.5 text-[13px] outline-none placeholder:text-muted-foreground dark:bg-white/10"
        />
        <button
          type="button"
          onClick={submit}
          disabled={busy || (!input.trim() && pending.length === 0)}
          className="grid h-[42px] w-[42px] place-items-center rounded-2xl bg-ink text-white shadow-ink disabled:opacity-40"
          aria-label={t("পাঠান", "Send")}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

function MessageBubble({ m }: { m: UIMessage }) {
  const isUser = m.role === "user";
  return (
    <div className={`flex gap-2 ${isUser ? "justify-end" : "justify-start"}`}>
      {!isUser && (
        <div className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent to-lavender text-white shadow-soft">
          <Sparkles className="h-3.5 w-3.5" />
        </div>
      )}
      <div className={`max-w-[85%] space-y-1.5 ${isUser ? "items-end" : "items-start"}`}>
        {m.parts.map((part, i) => {
          if (part.type === "text") {
            const shown = isUser ? part.text : cleanAssistantText(part.text);
            if (!shown) return null;
            return (
              <div
                key={i}
                className={`whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                  isUser
                    ? "bg-ink text-white shadow-ink"
                    : "bg-white/80 text-foreground shadow-soft dark:bg-white/10"
                }`}
              >
                {shown}
              </div>
            );
          }
          if (part.type?.startsWith("tool-")) {
            const p = part as any;
            const state = p.state as string | undefined;
            const done = state === "output-available";
            const errored = state === "output-error";
            const success = done && p.output?.success !== false;
            const summary = done
              ? typeof p.output?.message === "string" && p.output.message
                ? p.output.message
                : success
                  ? "Completed successfully"
                  : "Action blocked or failed"
              : errored
                ? "Could not be completed"
                : "Working…";
            return (
              <div
                key={i}
                className="hairline rounded-2xl bg-white/70 px-3 py-2 text-[12px] dark:bg-white/5"
              >
                <div className="flex items-center gap-1.5 font-medium text-muted-foreground">
                  {errored ? (
                    <AlertCircle className="h-3.5 w-3.5 text-red-500" />
                  ) : success ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Wrench className="h-3.5 w-3.5 animate-pulse" />
                  )}
                  <span
                    className={`${success || !done ? "text-foreground" : "text-red-500"} line-clamp-2`}
                  >
                    {cleanAssistantText(String(summary)).slice(0, 220)}
                  </span>
                </div>
              </div>
            );
          }
          return null;
        })}
      </div>
    </div>
  );
}
