import { toast } from "sonner";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { apiUrl } from "@/lib/api-url";
import {
  AlertCircle,
  ArrowUp,
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Edit3,
  ImageIcon,
  Loader2,
  MessageSquare,
  Mic,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SquarePen,
  Trash2,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { useLang } from "@/lib/lang";
import { supabase } from "@/lib/db";
import { cleanAssistantText } from "@/lib/chat-clean";
import { useVoiceInput } from "@/hooks/use-voice-input";
import { liveToolStatus } from "@/lib/tool-status";
import { uploadChatFile } from "@/lib/chat-uploads";
import {
  listAiProviders,
  getAiPrompts,
  saveAdminAiPreferences,
} from "@/lib/ai-discovery.functions";
import { AConfirm } from "@/components/admin/controls";

const STORAGE_KEY = "smfta-admin-ai-chat-messages-v3";
const CHAT_ID_STORAGE = "smfta-admin-ai-chat-id-v2";
const SELECTED_KEY_STORAGE = "smfta-admin-ai-selected-key-id-v5";
const SELECTED_MODEL_STORAGE = "smfta-admin-ai-selected-model-v1";
const FULL_ACCESS_STORAGE = "smfta-admin-ai-full-access-v1";
const STORAGE_TS_KEY = "smfta-admin-ai-chat-messages-ts-v3";
const HISTORY_TTL_MS = 24 * 60 * 60 * 1000;

const SERIF_FONT = 'Georgia, Cambria, "Times New Roman", Times, serif';

type ProviderKind = "google" | "openai" | "anthropic" | "xai" | "groq" | "mistral" | "custom";
type SavedKey = {
  id: string;
  label: string;
  ai_scope: "admin" | "website";
  provider_kind: ProviderKind;
  default_model: string | null;
  active_model?: string | null;
  discovered_models?: string[];
  is_active: boolean;
  chain_status?: string;
};

type ConversationSummary = {
  id: string;
  title: string;
  model: string;
  provider: string;
  messageCount: number;
  preview: string;
  created_at: string;
  updated_at: string;
};

function loadMessages(): UIMessage[] | null {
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
      .filter(
        (message: any) =>
          message?.id !== "welcome" &&
          typeof message?.role === "string" &&
          Array.isArray(message?.parts),
      )
      .map((message: any) => ({
        ...message,
        parts: message.parts.filter((part: any) => {
          if (typeof part?.type === "string" && part.type.startsWith("tool-")) {
            return part.state === "output-available";
          }
          return part?.type !== "step-start";
        }),
      }))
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

function getModelsForKey(key: SavedKey | null): string[] {
  if (!key) return [];
  const raw = [
    ...(Array.isArray(key.discovered_models) ? key.discovered_models : []),
    key.active_model ?? "",
    key.default_model ?? "",
  ]
    .map((m) => String(m ?? "").trim())
    .filter(Boolean);
  return Array.from(new Set(raw));
}

function formatChatTimestamp(iso?: string | null): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function AiChatPanel({
  compact = false,
  onClose,
}: {
  compact?: boolean;
  onClose?: () => void;
}) {
  const { lang, t } = useLang();
  const navigate = useNavigate();
  const listProvidersFn = useServerFn(listAiProviders);
  const getAiPromptsFn = useServerFn(getAiPrompts);
  const saveAdminAiPrefsFn = useServerFn(saveAdminAiPreferences);
  const [chatId, setChatId] = useState(getInitialChatId);
  const [input, setInput] = useState("");
  const [savedKeys, setSavedKeys] = useState<SavedKey[]>([]);
  const [selectedKeyId, setSelectedKeyId] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(SELECTED_KEY_STORAGE) || "";
  });
  const [selectedModel, setSelectedModel] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(SELECTED_MODEL_STORAGE) || "";
  });
  const [fullAccess, setFullAccess] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem(FULL_ACCESS_STORAGE) !== "false";
  });
  const prefsHydratedRef = useRef(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);

  // Admin AI Chat History state
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [historySearch, setHistorySearch] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const navigatedRef = useRef<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const modelPickerRef = useRef<HTMLDivElement>(null);
  const hydratedRef = useRef(false);
  const stickToBottomRef = useRef(true);
  const [pending, setPending] = useState<
    { url: string; mime: string; name: string; storagePath: string }[]
  >([]);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(SELECTED_KEY_STORAGE, selectedKeyId);
    if (prefsHydratedRef.current && selectedKeyId) {
      void saveAdminAiPrefsFn({ data: { selectedKeyId } }).catch(() => {});
    }
  }, [selectedKeyId, saveAdminAiPrefsFn]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(SELECTED_MODEL_STORAGE, selectedModel);
    if (prefsHydratedRef.current && selectedModel) {
      void saveAdminAiPrefsFn({ data: { selectedModel } }).catch(() => {});
    }
  }, [selectedModel, saveAdminAiPrefsFn]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(FULL_ACCESS_STORAGE, fullAccess ? "true" : "false");
    if (prefsHydratedRef.current) {
      void saveAdminAiPrefsFn({ data: { fullAccess } }).catch(() => {});
    }
  }, [fullAccess, saveAdminAiPrefsFn]);

  // Close popovers on outside click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
      if (modelPickerRef.current && !modelPickerRef.current.contains(e.target as Node)) {
        setModelPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [list, serverPrefs] = await Promise.all([
          listProvidersFn({ data: { scope: "admin" } }) as Promise<SavedKey[]>,
          getAiPromptsFn().catch(() => null),
        ]);
        const activeKeys = (list ?? []).filter((k) => k.is_active && k.ai_scope === "admin");
        setSavedKeys(activeKeys);

        const preferredKeyId =
          (serverPrefs?.adminSelectedKeyId &&
          activeKeys.some((k) => k.id === serverPrefs.adminSelectedKeyId)
            ? serverPrefs.adminSelectedKeyId
            : selectedKeyId) || "";
        const preferredModel = serverPrefs?.adminSelectedModel || selectedModel || "";
        if (typeof serverPrefs?.adminFullAccess === "boolean") {
          setFullAccess(serverPrefs.adminFullAccess);
        }

        if (activeKeys.length > 0) {
          const matchedKey = activeKeys.find((k) => k.id === preferredKeyId) ?? activeKeys[0]!;
          setSelectedKeyId(matchedKey.id);
          const keyModels = getModelsForKey(matchedKey);
          if (!preferredModel || (keyModels.length > 0 && !keyModels.includes(preferredModel))) {
            setSelectedModel(
              matchedKey.active_model || matchedKey.default_model || keyModels[0] || "",
            );
          } else {
            setSelectedModel(preferredModel);
          }
        }
        prefsHydratedRef.current = true;
      } catch {
        setSavedKeys([]);
        prefsHydratedRef.current = true;
      }
    })();
  }, [listProvidersFn, getAiPromptsFn]);

  const loadConversationList = useCallback(async () => {
    try {
      const { data: authData } = await supabase.auth.getSession();
      const token = authData.session?.access_token;
      const res = await fetch(apiUrl("/api/chat?list=1"), {
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.conversations)) {
          setConversations(json.conversations);
        }
      }
    } catch {
      // ignore network error
    }
  }, []);

  useEffect(() => {
    void loadConversationList();
  }, [loadConversationList]);

  const providerOptions: SavedKey[] = savedKeys;
  const activeKey = useMemo(
    () => providerOptions.find((k) => k.id === selectedKeyId) ?? providerOptions[0] ?? null,
    [providerOptions, selectedKeyId],
  );
  const displayedModel = useMemo(() => {
    const available = getModelsForKey(activeKey);
    if (selectedModel && (!available.length || available.includes(selectedModel))) {
      return selectedModel;
    }
    return (
      activeKey?.active_model ||
      activeKey?.default_model ||
      available[0] ||
      "gemini-3-flash-preview"
    );
  }, [activeKey, selectedModel]);

  const { messages, sendMessage, status, error, setMessages } = useChat({
    id: chatId,
    transport: new DefaultChatTransport({
      api: apiUrl("/api/chat"),
      credentials: "include",
      prepareSendMessagesRequest: ({ messages: msgList, body }) => {
        const recent = msgList.slice(-6).map((m, idx, arr) => {
          const isLast = idx === arr.length - 1;
          if (isLast || !Array.isArray(m.parts)) return m;
          const compactParts = m.parts.filter((p: any) => p?.type === "text" || p?.type === "file");
          return compactParts.length ? { ...m, parts: compactParts } : m;
        });
        return {
          body: {
            ...(body ?? {}),
            messages: recent,
            chatId,
            lang,
            selectedKeyId: activeKey?.id || undefined,
            selectedModel: displayedModel !== "auto" ? displayedModel : undefined,
            fullAccess,
          },
        };
      },
      headers: async (): Promise<Record<string, string>> => {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        return token ? { Authorization: `Bearer ${token}` } : {};
      },
      body: () => ({
        chatId,
        lang,
        selectedKeyId: activeKey?.id || undefined,
        selectedModel: displayedModel !== "auto" ? displayedModel : undefined,
        fullAccess,
      }),
    }),
    messages: loadMessages() ?? [],
    onFinish: () => {
      void loadConversationList();
    },
    onError: (err) => {
      console.error("[admin-ai-chat]", err);
    },
  });

  const loadSpecificConversation = useCallback(
    async (targetChatId: string) => {
      try {
        const { data: authData } = await supabase.auth.getSession();
        const token = authData.session?.access_token;
        const res = await fetch(apiUrl(`/api/chat?chatId=${encodeURIComponent(targetChatId)}`), {
          credentials: "include",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          const dbMessages = Array.isArray(data?.messages)
            ? data.messages.filter(
                (message: any) =>
                  message?.id !== "welcome" &&
                  typeof message?.role === "string" &&
                  Array.isArray(message?.parts),
              )
            : [];
          setMessages(dbMessages);
          if (typeof window !== "undefined") {
            window.localStorage.setItem(CHAT_ID_STORAGE, targetChatId);
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(dbMessages));
            window.localStorage.setItem(STORAGE_TS_KEY, String(Date.now()));
          }
        }
      } catch {
        // fallback to localStorage messages
      }
    },
    [setMessages],
  );

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    void loadSpecificConversation(chatId);
  }, [chatId, loadSpecificConversation]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
      window.localStorage.setItem(STORAGE_TS_KEY, String(Date.now()));
    } catch {
      /* ignore localStorage quota errors */
    }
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
  const hasConversation = messages.some((m) => m.id !== "welcome");
  const activeConversationObj = useMemo(
    () => conversations.find((c) => c.id === chatId) ?? null,
    [conversations, chatId],
  );

  const filteredConversations = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.preview.toLowerCase().includes(q) ||
        c.model.toLowerCase().includes(q),
    );
  }, [conversations, historySearch]);

  const voice = useVoiceInput(
    (text) => setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text)),
    lang === "bn" ? "bn-BD" : "en-US",
  );

  const submitPrompt = (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if ((!text && pending.length === 0) || busy) return;
    if (!overrideText) setInput("");
    setQuickActionsOpen(false);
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
        toast.error(t("লগইন প্রয়োজন — আগে সাইন ইন করুন।", "Login required — sign in first."));
        return;
      }
      const uploaded: typeof pending = [];
      for (const file of Array.from(list)) {
        const { upload, error: upErr } = await uploadChatFile(file, uid, chatId);
        if (upErr || !upload) {
          toast.error(`Upload failed (${file.name}): ${upErr ?? "unknown error"}`);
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

  const startNewConversation = () => {
    const next = crypto.randomUUID();
    setChatId(next);
    setMoreMenuOpen(false);
    setDrawerOpen(false);
    try {
      window.localStorage.setItem(CHAT_ID_STORAGE, next);
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(STORAGE_TS_KEY);
    } catch {
      /* ignore localStorage quota errors */
    }
    setMessages([]);
  };

  const selectPreviousConversation = async (targetId: string) => {
    setChatId(targetId);
    setDrawerOpen(false);
    await loadSpecificConversation(targetId);
  };

  const saveConversationRename = async (targetId: string) => {
    const clean = renameDraft.trim();
    if (!clean) {
      setRenamingId(null);
      return;
    }
    try {
      const { data: authData } = await supabase.auth.getSession();
      const token = authData.session?.access_token;
      const res = await fetch(apiUrl("/api/chat"), {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ chatId: targetId, title: clean }),
      });
      if (res.ok) {
        setConversations((prev) =>
          prev.map((c) => (c.id === targetId ? { ...c, title: clean } : c)),
        );
        toast.success(t("কনভারসেশন নাম আপডেট হয়েছে", "Conversation renamed"));
      }
    } catch {
      toast.error(t("নাম পরিবর্তন করা যায়নি", "Failed to rename conversation"));
    } finally {
      setRenamingId(null);
    }
  };

  const confirmDeleteConversation = async () => {
    if (!confirmDeleteId) return;
    const targetId = confirmDeleteId;
    setConfirmDeleteId(null);
    try {
      const { data: authData } = await supabase.auth.getSession();
      const token = authData.session?.access_token;
      const res = await fetch(apiUrl(`/api/chat?chatId=${encodeURIComponent(targetId)}`), {
        method: "DELETE",
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c.id !== targetId));
        if (targetId === chatId) {
          startNewConversation();
        }
        toast.success(t("কনভারসেশন মুছে ফেলা হয়েছে", "Conversation deleted"));
      }
    } catch {
      toast.error(t("মুছে ফেলা যায়নি", "Failed to delete conversation"));
    }
  };

  const quickCommands = [
    {
      label: t("সব প্রোভাইডার স্ক্যান ও টেস্ট", "Scan & Test Providers"),
      prompt: "সব Admin AI ও Custom Provider scan এবং test করে বর্তমান স্ট্যাটাস জানাও।",
    },
    {
      label: t("স্টোরের লাইভ পরিসংখ্যান", "Live Store Stats"),
      prompt: "SMFTA SHOP-এর সব product, order, wallet topup ও user পরিসংখ্যান দেখাও।",
    },
    {
      label: t("সব AI পারমিশন চালু করো", "Grant All 52 AI Permissions"),
      prompt: "manage_ai_permissions দিয়ে সব AI পারমিশন enable_all করে নিশ্চিত করো।",
    },
    {
      label: t("পেন্ডিং অর্ডার চেক", "Check Pending Orders"),
      prompt: "সব সাম্প্রতিক ও pending order গুলো তালিকা আকারে দেখাও।",
    },
  ];

  const handleSelectProviderModel = (key: SavedKey, modelName: string) => {
    setSelectedKeyId(key.id);
    setSelectedModel(modelName);
    setModelPickerOpen(false);
  };

  const navigateAdmin = (path: string) => {
    setDrawerOpen(false);
    setMoreMenuOpen(false);
    setModelPickerOpen(false);
    navigate({ to: path as any }).catch(() => {});
  };

  return (
    <div
      className={`relative flex flex-col overflow-hidden bg-[#191816] text-[#f5f1ea] ${
        compact ? "h-[580px] sm:h-[620px]" : "h-full min-h-[540px]"
      }`}
    >
      {/* Top Bar — Matches SMFTA AI Pro Header */}
      <header className="relative z-20 flex shrink-0 items-center justify-between px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setDrawerOpen((v) => !v);
              void loadConversationList();
            }}
            aria-label={t("চ্যাট হিস্ট্রি ও মেনু খুলুন", "Open conversation history & menu")}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-[#272522] text-[#e8e3db] transition-colors hover:bg-[#312e2a]"
          >
            <svg width="16" height="12" viewBox="0 0 16 12" fill="none" aria-hidden="true">
              <path
                d="M1 2.25H15M1 9.75H10"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
              />
            </svg>
          </button>

          <div className="flex min-w-0 flex-col">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] bg-[#cf6d4d] text-[#fffaf5] shadow-[0_2px_10px_rgba(207,109,77,0.32)]">
                <Zap className="h-3.5 w-3.5 fill-current" />
              </span>
              <span
                className="truncate text-[18px] font-semibold tracking-[-0.015em] text-[#f5f1ea]"
                style={{ fontFamily: SERIF_FONT }}
              >
                {activeConversationObj?.title || "SMFTA AI Pro"}
              </span>
            </div>
          </div>
        </div>

        <div className="relative flex shrink-0 items-center gap-2" ref={moreMenuRef}>
          <button
            type="button"
            onClick={startNewConversation}
            title={t("নতুন কনভারসেশন", "New conversation")}
            className="hidden items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#272522] px-3 py-1.5 text-[12px] font-medium text-[#e8e3db] transition-colors hover:bg-[#312e2a] sm:inline-flex"
          >
            <SquarePen className="h-3.5 w-3.5 text-[#cf6d4d]" />
            <span>{t("নতুন চ্যাট", "New Chat")}</span>
          </button>

          <button
            type="button"
            onClick={() => setMoreMenuOpen((v) => !v)}
            aria-label={t("অন্যান্য অপশন", "More options")}
            className="grid h-10 w-10 place-items-center rounded-full border border-white/[0.08] bg-[#272522] text-[#e8e3db] transition-colors hover:bg-[#312e2a]"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t("বন্ধ করুন", "Close")}
              className="grid h-10 w-10 place-items-center rounded-full border border-white/[0.08] bg-[#272522] text-[#e8e3db] transition-colors hover:bg-[#312e2a]"
            >
              <X className="h-4 w-4" />
            </button>
          )}

          {moreMenuOpen && (
            <div className="absolute right-0 top-12 z-40 w-64 rounded-2xl border border-white/10 bg-[#24221f] p-1.5 text-[13px] shadow-[0_20px_48px_rgba(0,0,0,0.65)]">
              <button
                type="button"
                onClick={() => {
                  setFullAccess((v) => !v);
                  toast.success(
                    !fullAccess
                      ? t("Full Admin Permission চালু হয়েছে", "Full Admin Permission enabled")
                      : t("Confirmation Mode চালু হয়েছে", "Confirmation Mode enabled"),
                  );
                }}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[#f5f1ea] transition-colors hover:bg-white/[0.06]"
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#cf6d4d]" />
                  <span>{t("সব কাজের অনুমতি", "Full Admin Access")}</span>
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                    fullAccess ? "bg-[#cf6d4d]/25 text-[#f3a48a]" : "bg-white/10 text-[#9c968e]"
                  }`}
                >
                  {fullAccess ? "ON" : "OFF"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigateAdmin("/admin/ai-settings")}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[#e2ddd5] transition-colors hover:bg-white/[0.06]"
              >
                <Settings className="h-4 w-4 text-[#9c968e]" />
                <span>{t("Admin AI Providers", "Admin AI Providers")}</span>
              </button>

              <button
                type="button"
                onClick={() => navigateAdmin("/admin/ai-permissions")}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[#e2ddd5] transition-colors hover:bg-white/[0.06]"
              >
                <ShieldCheck className="h-4 w-4 text-[#9c968e]" />
                <span>{t("AI পারমিশন (52টি)", "AI Permissions (52)")}</span>
              </button>

              <div className="my-1 border-t border-white/[0.07]" />

              <button
                type="button"
                onClick={startNewConversation}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[#e2ddd5] transition-colors hover:bg-white/[0.06]"
              >
                <SquarePen className="h-4 w-4 text-[#cf6d4d]" />
                <span>{t("নতুন চ্যাট শুরু করুন", "New conversation")}</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Slide-over Conversation History & Quick Commands Drawer */}
      {drawerOpen && (
        <div className="absolute inset-0 z-30 flex">
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-80 max-w-[88%] flex-col border-r border-white/[0.08] bg-[#1f1d1b] p-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3">
              <div className="flex items-center gap-2">
                <span className="grid h-6 w-6 place-items-center rounded-md bg-[#cf6d4d] text-white">
                  <Zap className="h-3.5 w-3.5 fill-current" />
                </span>
                <span
                  className="text-[15px] font-semibold text-[#f5f1ea]"
                  style={{ fontFamily: SERIF_FONT }}
                >
                  SMFTA AI Pro
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close menu"
                className="grid h-8 w-8 place-items-center rounded-lg text-[#9c968e] hover:bg-white/[0.06] hover:text-[#f5f1ea]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={startNewConversation}
              className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#272522] px-3 py-2.5 text-[13px] font-medium text-[#f5f1ea] transition-colors hover:bg-[#312e2a]"
            >
              <SquarePen className="h-4 w-4 text-[#cf6d4d]" />
              <span>{t("নতুন কনভারসেশন", "New Conversation")}</span>
            </button>

            {/* Search Conversation */}
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7d7871]" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder={t("কনভারসেশন খুঁজুন...", "Search conversations...")}
                className="w-full rounded-xl border border-white/[0.08] bg-[#24221f] py-2 pl-8 pr-3 text-[12.5px] text-[#f5f1ea] outline-none placeholder:text-[#7d7871] focus:border-[#cf6d4d]/60"
              />
            </div>

            {/* Firestore-persisted Conversation List */}
            <div className="mt-4 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#7d7871]">
              <span>{t("চ্যাট হিস্ট্রি (Firestore)", "Chat History (Firestore)")}</span>
              <span>{filteredConversations.length}</span>
            </div>

            <div className="mt-2 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {filteredConversations.length === 0 ? (
                <div className="rounded-xl border border-white/[0.05] bg-[#24221f]/60 px-3 py-4 text-center text-[12px] text-[#8c867e]">
                  {t("কোনো সংরক্ষিত কনভারসেশন নেই।", "No saved conversations yet.")}
                </div>
              ) : (
                filteredConversations.map((conv) => {
                  const isCurrent = conv.id === chatId;
                  const isRenaming = renamingId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      className={`group rounded-xl border p-2.5 transition-colors ${
                        isCurrent
                          ? "border-[#cf6d4d]/50 bg-[#cf6d4d]/15"
                          : "border-white/[0.06] bg-[#24221f]/80 hover:bg-[#2a2724]"
                      }`}
                    >
                      {isRenaming ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void saveConversationRename(conv.id);
                              if (e.key === "Escape") setRenamingId(null);
                            }}
                            autoFocus
                            className="min-w-0 flex-1 rounded-lg border border-[#cf6d4d]/50 bg-[#191816] px-2 py-1 text-[12px] text-white outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void saveConversationRename(conv.id)}
                            className="rounded-lg bg-[#cf6d4d] px-2 py-1 text-[11px] font-semibold text-white"
                          >
                            {t("সেভ", "Save")}
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => void selectPreviousConversation(conv.id)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-1.5">
                              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#cf6d4d]" />
                              <span className="truncate text-[12.5px] font-medium text-[#f5f1ea]">
                                {conv.title}
                              </span>
                            </div>
                            {conv.preview && (
                              <p className="mt-1 line-clamp-1 text-[11px] text-[#9c968e]">
                                {conv.preview}
                              </p>
                            )}
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-[#8c867e]">
                              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[#d6d1c8]">
                                {conv.model}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-2.5 w-2.5" />
                                {formatChatTimestamp(conv.updated_at)}
                              </span>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-1 opacity-85 group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(conv.id);
                                setRenameDraft(conv.title);
                              }}
                              title={t("নাম পরিবর্তন করুন", "Rename conversation")}
                              className="grid h-6 w-6 place-items-center rounded-md text-[#9c968e] hover:bg-white/10 hover:text-white"
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(conv.id)}
                              title={t("মুছে ফেলুন", "Delete conversation")}
                              className="grid h-6 w-6 place-items-center rounded-md text-[#9c968e] hover:bg-red-500/20 hover:text-red-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-[#7d7871]">
              {t("দ্রুত কমান্ড", "Quick Commands")}
            </div>
            <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto">
              {quickCommands.map((cmd) => (
                <button
                  key={cmd.label}
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    submitPrompt(cmd.prompt);
                  }}
                  className="w-full rounded-xl px-2.5 py-1.5 text-left text-[12px] text-[#d6d1c8] transition-colors hover:bg-white/[0.06] hover:text-[#f5f1ea]"
                >
                  {cmd.label}
                </button>
              ))}
            </div>

            <div className="mt-3 space-y-1 border-t border-white/[0.08] pt-2.5 text-[12px]">
              <button
                type="button"
                onClick={() => navigateAdmin("/admin/ai-settings")}
                className="flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-[#d6d1c8] hover:bg-white/[0.06]"
              >
                <span>{t("AI Provider সেটিংস", "AI Provider Settings")}</span>
                <span className="text-[#7d7871]">→</span>
              </button>
              <button
                type="button"
                onClick={() => navigateAdmin("/admin/ai-permissions")}
                className="flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-[#d6d1c8] hover:bg-white/[0.06]"
              >
                <span>{t("সব অনুমতি দেখুন", "All 52 AI Permissions")}</span>
                <span className="text-[#7d7871]">→</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Custom Confirmation Modal for Deleting a Conversation */}
      <AConfirm
        open={Boolean(confirmDeleteId)}
        onClose={() => setConfirmDeleteId(null)}
        title={t("কনভারসেশন মুছে ফেলবেন?", "Delete Conversation?")}
        message={t(
          "এই চ্যাট হিস্ট্রি Firestore থেকে স্থায়ীভাবে মুছে যাবে। আপনি কি নিশ্চিত?",
          "This conversation will be permanently removed from Firestore. Are you sure?",
        )}
        confirmLabel={t("মুছে ফেলুন", "Delete")}
        danger
        onConfirm={confirmDeleteConversation}
      />

      {/* Center Stage: Minimalist Empty Hero OR Active Conversation */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex flex-1 flex-col overflow-y-auto px-4 sm:px-6"
      >
        {!hasConversation ? (
          <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center py-8 text-center">
            <div className="grid h-12 w-12 place-items-center rounded-[14px] bg-[#cf6d4d] text-[#fffaf5] shadow-[0_8px_28px_rgba(207,109,77,0.3)]">
              <Zap className="h-6 w-6 fill-current" />
            </div>
            <h2
              className="mt-5 text-[26px] font-normal tracking-[-0.015em] text-[#f5f1ea] sm:text-[30px]"
              style={{ fontFamily: SERIF_FONT }}
            >
              What can I help with?
            </h2>
            {!activeKey && (
              <button
                type="button"
                onClick={() => navigateAdmin("/admin/ai-settings")}
                className="mt-4 rounded-xl border border-white/10 bg-[#24221f] px-3.5 py-2 text-[12px] text-[#cfc9c0] transition-colors hover:border-[#cf6d4d]/50 hover:text-white"
              >
                {t(
                  "শুরু করতে Admin AI Provider যোগ করুন →",
                  "Add an Admin AI Provider in AI Settings →",
                )}
              </button>
            )}
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 py-3">
            {messages
              .filter((m) => m.id !== "welcome")
              .map((m) => (
                <MessageBubble key={m.id} m={m} fallbackModel={displayedModel} />
              ))}
            {busy && (
              <div className="flex items-center gap-2.5 py-1 text-[13px] text-[#a7a198]">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] bg-[#cf6d4d] text-white">
                  <Zap className="h-3.5 w-3.5 animate-pulse fill-current" />
                </span>
                <span>
                  {liveToolStatus(messages as any[], lang === "bn") ?? t("ভাবছি…", "Thinking…")}
                </span>
              </div>
            )}
            {error && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-red-400/20 bg-red-950/30 p-3.5 text-[12.5px] text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{error.message}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Composer Region */}
      <div className="mx-auto w-full max-w-3xl shrink-0 px-3 pb-3 pt-1 sm:px-5 sm:pb-5">
        {quickActionsOpen && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {quickCommands.map((cmd) => (
              <button
                key={cmd.label}
                type="button"
                onClick={() => submitPrompt(cmd.prompt)}
                className="rounded-xl border border-white/[0.08] bg-[#24221f] px-3 py-1.5 text-[12px] text-[#dfd9d0] transition-colors hover:border-[#cf6d4d]/50 hover:bg-[#2c2925]"
              >
                {cmd.label}
              </button>
            ))}
          </div>
        )}

        {pending.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {pending.map((p, i) => (
              <div key={i} className="relative">
                {p.mime.startsWith("image/") ? (
                  <img
                    src={p.url}
                    className="h-12 w-12 rounded-xl border border-white/15 object-cover"
                    alt={p.name}
                  />
                ) : (
                  <div className="grid h-12 w-12 place-items-center rounded-xl border border-white/15 bg-[#24221f] text-[10px] font-medium text-[#cfc9c0]">
                    <ImageIcon className="h-4 w-4" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setPending((prev) => prev.filter((_, idx) => idx !== i))}
                  aria-label="Remove attachment"
                  className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full border border-white/15 bg-[#191816] text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="rounded-[22px] border border-white/[0.08] bg-[#24221f] px-4 pb-3 pt-3.5 shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,application/pdf,.txt,.md,.json,.csv"
            className="hidden"
            onChange={(e) => onPickFiles(e.target.files)}
          />

          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if ((e as any).nativeEvent?.isComposing || (e as any).keyCode === 229) return;
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submitPrompt();
              }
            }}
            rows={1}
            placeholder={`Ask ${activeKey?.label || "SMFTA AI Pro"} anything...`}
            className="max-h-36 min-h-[42px] w-full resize-none bg-transparent text-[15px] leading-relaxed text-[#f5f1ea] outline-none placeholder:text-[#7c7872]"
          />

          <div className="mt-2 flex items-center justify-between gap-2">
            {/* Bottom-Left Controls: + and Model Selector */}
            <div className="relative flex min-w-0 items-center gap-1" ref={modelPickerRef}>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || busy}
                title={t("ছবি বা ফাইল যুক্ত করুন", "Attach image or file")}
                aria-label={t("ফাইল যুক্ত করুন", "Attach files")}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#b8b3ab] transition-colors hover:bg-white/[0.06] hover:text-[#f5f1ea] disabled:opacity-40"
              >
                {uploading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-5 w-5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setModelPickerOpen((v) => !v)}
                aria-label={t("মডেল পরিবর্তন করুন", "Select AI model")}
                className="inline-flex max-w-[210px] items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[13px] font-medium text-[#d6d1c8] transition-colors hover:bg-white/[0.06] hover:text-white sm:max-w-[280px]"
              >
                <span className="truncate">{displayedModel}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8e887f]" />
              </button>

              {modelPickerOpen && (
                <div className="absolute bottom-12 left-0 z-40 max-h-80 w-72 overflow-y-auto rounded-2xl border border-white/10 bg-[#22201d] p-2 shadow-[0_20px_48px_rgba(0,0,0,0.72)]">
                  <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#8c867e]">
                    {t("Admin AI Providers ও মডেল", "Admin AI Providers & Models")}
                  </div>
                  {providerOptions.length === 0 ? (
                    <div className="px-2.5 py-3 text-[12.5px] text-[#9c968e]">
                      {t("Google AI Studio ডিফল্ট মডেল সক্রিয়।", "Google AI Studio Gemini models active.")}
                    </div>
                  ) : (
                    providerOptions.map((key) => {
                      const models = getModelsForKey(key);
                      const fallbackModel = key.active_model || key.default_model || "gemini-3-flash-preview";
                      const modelList = models.length ? models.slice(0, 12) : [fallbackModel];
                      return (
                        <div key={key.id} className="mt-1.5 border-t border-white/[0.06] pt-1.5 first:mt-0 first:border-t-0 first:pt-0">
                          <div className="flex items-center justify-between px-2.5 py-1 text-[11.5px] font-semibold text-[#cf6d4d]">
                            <span className="truncate">{key.label}</span>
                            <span className="text-[10px] uppercase text-[#8c867e]">
                              {key.provider_kind}
                            </span>
                          </div>
                          {modelList.map((mName) => {
                            const isSelected = activeKey?.id === key.id && displayedModel === mName;
                            return (
                              <button
                                key={`${key.id}:${mName}`}
                                type="button"
                                onClick={() => handleSelectProviderModel(key, mName)}
                                className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                                  isSelected
                                    ? "bg-[#cf6d4d]/20 text-white"
                                    : "text-[#d6d1c8] hover:bg-white/[0.06]"
                                }`}
                              >
                                <span className="truncate">{mName}</span>
                                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#cf6d4d]" />}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })
                  )}
                  <div className="mt-2 border-t border-white/[0.08] pt-1.5">
                    <button
                      type="button"
                      onClick={() => navigateAdmin("/admin/ai-settings")}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12px] font-medium text-[#d6d1c8] hover:bg-white/[0.06]"
                    >
                      <span>{t("Provider যোগ / Scan করুন", "Manage & Scan Providers")}</span>
                      <span>→</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom-Right Controls: Mic, Quick Actions Waveform, Coral Send Button */}
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={voice.toggle}
                disabled={busy || !voice.supported}
                title={
                  voice.supported
                    ? t("ভয়েস ইনপুট", "Voice input")
                    : t("এই ব্রাউজারে ভয়েস সাপোর্ট নেই", "Voice input unavailable")
                }
                aria-label={t("ভয়েস ইনপুট", "Voice input")}
                className={`grid h-9 w-9 place-items-center rounded-full transition-colors disabled:opacity-35 ${
                  voice.listening
                    ? "animate-pulse bg-red-500 text-white"
                    : "text-[#b8b3ab] hover:bg-white/[0.06] hover:text-[#f5f1ea]"
                }`}
              >
                <Mic className="h-[18px] w-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => setQuickActionsOpen((v) => !v)}
                title={t("দ্রুত অ্যাকশন", "Quick Admin Actions")}
                aria-label={t("দ্রুত অ্যাকশন", "Quick actions")}
                className={`grid h-9 w-9 place-items-center rounded-full transition-colors ${
                  quickActionsOpen
                    ? "bg-white/10 text-[#cf6d4d]"
                    : "text-[#b8b3ab] hover:bg-white/[0.06] hover:text-[#f5f1ea]"
                }`}
              >
                <AudioLines className="h-[18px] w-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => submitPrompt()}
                disabled={busy || (!input.trim() && pending.length === 0)}
                aria-label={t("পাঠান", "Send message")}
                className="grid h-10 w-10 place-items-center rounded-full bg-[#cf6d4d] text-[#191816] transition-all hover:bg-[#dc7a59] disabled:bg-[#5c392d] disabled:text-[#a1857b]"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-[18px] w-[18px] stroke-[2.25]" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MessageBubble({ m, fallbackModel }: { m: UIMessage; fallbackModel: string }) {
  const isUser = m.role === "user";
  const anyMsg = m as any;
  const timestamp = formatChatTimestamp(anyMsg.createdAt || anyMsg.created_at);
  const modelLabel = !isUser ? String(anyMsg.model || fallbackModel || "gemini-3-flash-preview") : null;

  return (
    <div className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}>
      {!isUser && (
        <div className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[8px] bg-[#cf6d4d] text-white shadow-[0_2px_10px_rgba(207,109,77,0.28)]">
          <Zap className="h-3.5 w-3.5 fill-current" />
        </div>
      )}
      <div className={`flex max-w-[85%] flex-col gap-2 ${isUser ? "items-end" : "items-start"}`}>
        {m.parts.map((part, i) => {
          if (part.type === "text") {
            const shown = isUser ? part.text : cleanAssistantText(part.text);
            if (!shown) return null;
            return (
              <div
                key={i}
                className={`whitespace-pre-wrap text-[14px] leading-relaxed ${
                  isUser
                    ? "rounded-[18px] border border-white/[0.06] bg-[#2a2724] px-4 py-2.5 text-[#f5f1ea]"
                    : "py-0.5 text-[#efebe4]"
                }`}
              >
                {shown}
              </div>
            );
          }
          if (part.type?.startsWith("tool-")) {
            const p = part as any;
            const toolName = String(part.type).replace(/^tool-/, "");
            const state = p.state as string | undefined;
            const done = state === "output-available";
            const errored = state === "output-error";
            const success = done && p.output?.success !== false;
            const summary = done
              ? typeof p.output?.message === "string" && p.output.message
                ? p.output.message
                : success
                  ? "Completed & DB verified"
                  : "Action blocked or failed"
              : errored
                ? "Could not be completed"
                : "Executing tool…";
            return (
              <div
                key={i}
                className="rounded-xl border border-white/[0.08] bg-[#24221f] px-3 py-2 text-[12px]"
              >
                <div className="flex items-center justify-between gap-2 pb-1 text-[10.5px] text-[#8c867e]">
                  <span className="font-mono font-semibold text-[#cf6d4d]">{toolName}</span>
                  <span>{done ? (success ? "Verified ✓" : "Blocked") : "Running"}</span>
                </div>
                <div className="flex items-center gap-2 font-medium text-[#b5afa6]">
                  {errored ? (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                  ) : success ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <Wrench className="h-3.5 w-3.5 shrink-0 animate-pulse text-[#cf6d4d]" />
                  )}
                  <span
                    className={`${success || !done ? "text-[#e9e4dc]" : "text-red-300"} line-clamp-2`}
                  >
                    {cleanAssistantText(String(summary)).slice(0, 220)}
                  </span>
                </div>
              </div>
            );
          }
          if (part.type === "file") {
            const fp = part as any;
            if (typeof fp.mediaType === "string" && fp.mediaType.startsWith("image/") && fp.url) {
              return (
                <img
                  key={i}
                  src={fp.url}
                  alt={fp.filename ?? "Attachment"}
                  className="max-h-48 rounded-xl border border-white/10 object-cover"
                />
              );
            }
          }
          return null;
        })}

        {/* Message Timestamp & Model Information Footer */}
        {(timestamp || modelLabel) && (
          <div className="flex items-center gap-2 px-1 text-[10.5px] text-[#7c7872]">
            {modelLabel && (
              <span className="rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-[#a7a198]">
                {modelLabel}
              </span>
            )}
            {timestamp && <span>{timestamp}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
