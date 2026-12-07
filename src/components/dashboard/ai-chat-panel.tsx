import { toast } from "sonner";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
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
} from "lucide-react";
import { useLang } from "@/lib/lang";
import { supabase } from "@/integrations/supabase/client";
import { cleanAssistantText } from "@/lib/chat-clean";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useVoiceInput } from "@/hooks/use-voice-input";
import { liveToolStatus } from "@/lib/tool-status";
import { uploadChatFile } from "@/lib/chat-uploads";

const STORAGE_KEY = "ai-chat-messages-v2";
const CHAT_ID_STORAGE = "ai-chat-id-v1";
const SELECTED_KEY_STORAGE = "ai-selected-key-id-v4";
const STORAGE_TS_KEY = "ai-chat-messages-ts-v2";
const HISTORY_TTL_MS = 60 * 60 * 1000; // keep the conversation for 1 hour of inactivity

type ProviderKind = "google" | "openai" | "anthropic" | "xai" | "groq" | "custom";
type SavedKey = {
  id: string;
  label: string;
  provider_kind: ProviderKind;
  default_model: string | null;
  active_model?: string | null;
  is_active: boolean;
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
  const [dbReady, setDbReady] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(SELECTED_KEY_STORAGE, selectedKeyId);
  }, [selectedKeyId]);

  useEffect(() => {
    (async () => {
      const { data } = await (supabase as any)
        .from("ai_api_keys")
        .select("id,label,provider_kind,default_model,active_model,is_active")
        .eq("is_active", true)
        .order("created_at", { ascending: false });
      const keys = (data ?? []) as SavedKey[];
      setSavedKeys(keys);
      // Fall back to the first available saved key — no built-in provider.
      if (!keys.some((k) => k.id === selectedKeyId)) {
        setSelectedKeyId(keys[0]?.id ?? "");
      }
    })();
  }, []);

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
            ? 'নমস্কার! 👋 আমি admin panel-এর AI সহকারী। আমি করতে পারি:\n\n• নতুন Product / Category / Offer তৈরি\n• বিদ্যমান row edit / delete\n• Bulk তৈরি — যেমন "৫টা রিচার্জ কার্ড 500 টাকা দামে বানাও"\n• Settings (notice, slider) update\n• যেকোনো section-এ navigate — "products page-এ যাও"\n• Data query / stats দেখা\n• Error paste করলে ব্যাখ্যা ও সমাধান\n\nবাংলা বা English — যেভাবে ইচ্ছা বলুন।'
            : 'Hi! 👋 I\'m the admin panel AI assistant. I can:\n\n• Create products / categories / offers\n• Edit or delete existing rows\n• Bulk create — e.g. "make 5 recharge cards at ৳500"\n• Update settings (notice, slider)\n• Navigate to any section — "go to products"\n• Query stats\n• Explain and fix errors you paste\n\nAsk in Bangla or English.',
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
      console.error("[ai-chat]", err);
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
        if (!ensured) {
          setDbReady(true);
          return;
        }
        const { data: authData } = await supabase.auth.getSession();
        const token = authData.session?.access_token;
        const res = token
          ? await fetch(`/api/chat?chatId=${encodeURIComponent(ensured.chatId)}`, {
              headers: { Authorization: `Bearer ${token}` },
            })
          : null;
        if (res?.ok) {
          const data = await res.json();
          const dbMessages = Array.isArray(data?.messages)
            ? data.messages.filter(
                (message: any) =>
                  typeof message?.role === "string" && Array.isArray(message?.parts),
              )
            : [];
          if (dbMessages.length) setMessages(dbMessages);
        }
      } finally {
        setDbReady(true);
      }
    })();
  }, [ensureChat, setMessages]);

  // persist messages
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
      window.localStorage.setItem(STORAGE_TS_KEY, String(Date.now()));
    } catch {}
  }, [messages]);

  // handle navigate_to tool outputs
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

  // Track whether the user is at (or near) the bottom of the scroll area.
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distance < 80;
  }, []);

  // Only auto-scroll when the user is already pinned to the bottom.
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  const busy = status === "submitted" || status === "streaming";

  // Voice input never auto-sends: the transcript lands in the box for review/edit.
  const voice = useVoiceInput(
    (text) => setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text)),
    lang === "bn" ? "bn-BD" : "en-US",
  );

  const submit = () => {
    const text = input.trim();
    if ((!text && pending.length === 0) || busy) return;
    // No provider key saved yet — never fire a request.
    if (!activeKey) {
      toast.error(
        t(
          "কোনো AI API key নেই। আগে /admin/ai-settings থেকে key যোগ করো।",
          "No AI API key yet. Add a key in /admin/ai-settings first.",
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
        // Registered for automatic deletion 1 hour after upload.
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
    setDbReady(false);
    hydratedRef.current = false;
    try {
      window.localStorage.setItem(CHAT_ID_STORAGE, next);
    } catch {}
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(STORAGE_TS_KEY);
    } catch {}
    setMessages([welcome]);
    setTimeout(() => setDbReady(true), 0);
  };

  return (
    <div
      className={`flex flex-col ${compact ? "h-[560px]" : "h-[calc(100vh-14rem)] min-h-[520px]"}`}
    >
      <div className="hairline flex items-center justify-between gap-2 border-b border-white/40 px-3 py-1.5 text-[11px] text-muted-foreground dark:border-white/10">
        <div className="flex items-center gap-1.5">
          <select
            value={selectedKeyId}
            onChange={(e) => setSelectedKeyId(e.target.value)}
            className="rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-2 py-1 text-[11px] font-medium outline-none dark:bg-white/10"
          >
            {providerOptions.length ? (
              providerOptions.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))
            ) : (
              <option value="">
                {t("কোনো API key নেই", "No API key")}
              </option>
            )}
          </select>
          <button
            onClick={() => navigate({ to: "/admin/ai-settings" as any }).catch(() => {})}
            title={t("API key যোগ/পরিচালনা", "Add / manage API keys")}
            className="rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted px-2 py-1 hover:bg-white dark:bg-white/10 dark:hover:bg-white/20"
          >
            ⚙️
          </button>
        </div>
        <button
          onClick={clearChat}
          className="flex items-center gap-1 rounded-full px-2 py-1 hover:bg-white/60 dark:hover:bg-white/10"
        >
          <Trash2 className="h-3 w-3" /> {t("নতুন চ্যাট", "New chat")}
        </button>
      </div>
      <div className="px-3 py-1 text-[10px] text-muted-foreground">
        {activeKey
          ? t(
              `${activeKey.label} · model: ${activeKey.active_model ?? activeKey.default_model ?? "auto"}`,
              `${activeKey.label} · model: ${activeKey.active_model ?? activeKey.default_model ?? "auto"}`,
            )
          : t(
              "কোনো AI API key সেভ করা নেই — chat ব্যবহার করতে /admin/ai-settings এ গিয়ে key যোগ করো।",
              "No AI API key saved yet — add a key in /admin/ai-settings to use the chat.",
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
              liveToolStatus(messages as any[], lang === "bn") ??
              t("ভাবছি…", "Thinking…")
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
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Paperclip className="h-4 w-4" />
          )}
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
              ? "bg-red-500 text-white animate-pulse"
              : "bg-white/70 hover:bg-white dark:bg-white/10"
          }`}
        >
          <Mic className="h-4 w-4" />
        </button>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // Space must always type normally, never submit. Some mobile keyboards
            // synthesize Enter around Space, so only explicit Ctrl/Cmd+Enter sends.
            if (e.key === " " || e.code === "Space" || e.key === "Spacebar") return;
            if ((e as any).nativeEvent?.isComposing || (e as any).keyCode === 229) return;
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          placeholder={t(
            "যেমন: “Recharge ক্যাটাগরিতে ৩টা কার্ড বানাও ৫০০ টাকা”",
            "e.g. “Create 3 cards under Recharge at ৳500”",
          )}
          className="hairline max-h-40 min-h-[42px] flex-1 resize-none rounded-2xl bg-white/80 px-3.5 py-2.5 text-[13px] outline-none placeholder:text-muted-foreground dark:bg-white/10"
        />
        <button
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
                  ? "Updated successfully"
                  : "Not updated"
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
