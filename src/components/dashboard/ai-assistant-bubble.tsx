import { useState } from "react";
import { createPortal } from "react-dom";
import { Sparkles, X } from "lucide-react";
import { useLang } from "@/lib/lang";
import { AiChatPanel } from "./ai-chat-panel";

export function AiAssistantBubble({
  className = "fixed bottom-5 right-5 z-[80]",
}: {
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const { t } = useLang();

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={`${className} flex items-center gap-2 rounded-full bg-ink px-4 py-3 text-[12px] font-semibold text-white shadow-ink transition-transform hover:scale-105`}
        aria-label={t("AI সহকারী", "AI Assistant")}
      >
        <Sparkles className="h-4 w-4 text-yellow-300" />
        <span className="hidden sm:inline">{t("AI সহকারী", "AI Assistant")}</span>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[9995] flex items-end justify-end p-3 md:p-5">
            <div
              className="absolute inset-0 bg-black/30 backdrop-blur-sm"
              onClick={() => setOpen(false)}
            />
            <div className="glass-panel relative flex w-full max-w-[440px] flex-col overflow-hidden p-0">
              <div className="hairline flex items-center gap-2 border-b border-white/40 px-4 py-3 dark:border-white/10">
                <div className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-accent to-lavender text-white shadow-soft">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="flex-1">
                  <div className="text-[13px] font-bold">{t("AI সহকারী", "AI Assistant")}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {t("বাংলা / English", "Bangla / English")}
                  </div>
                </div>
                <button
                  onClick={() => setOpen(false)}
                  className="grid h-8 w-8 place-items-center rounded-full bg-white/60 dark:bg-white/10"
                  aria-label={t("বন্ধ", "Close")}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <AiChatPanel compact />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
