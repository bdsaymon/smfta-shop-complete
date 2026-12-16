import { useState } from "react";
import { createPortal } from "react-dom";
import { Zap } from "lucide-react";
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
        type="button"
        onClick={() => setOpen(true)}
        data-testid="admin-ai-bubble-trigger"
        className={`${className} flex items-center gap-1.5 rounded-full border border-white/10 bg-[#191816] px-3 py-2 text-[12px] font-semibold text-[#f5f1ea] shadow-[0_10px_24px_rgba(0,0,0,0.35)] transition-transform hover:scale-105`}
        aria-label={t("SMFTA AI Pro খুলুন", "Open SMFTA AI Pro")}
      >
        <span className="grid h-5 w-5 place-items-center rounded-md bg-[#cf6d4d] text-white">
          <Zap className="h-3 w-3 fill-current" />
        </span>
        <span className="hidden sm:inline">SMFTA AI Pro</span>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[9995] flex items-end justify-end p-2.5 sm:p-4">
            <div
              className="absolute inset-0 bg-black/45 backdrop-blur-[1.5px]"
              onClick={() => setOpen(false)}
            />
            <div
              data-testid="admin-ai-bubble-modal"
              className="relative flex max-h-[min(500px,70dvh)] w-[calc(100vw-1.25rem)] max-w-[360px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#191816] shadow-[0_24px_60px_rgba(0,0,0,0.6)] sm:max-w-[380px]"
            >
              <AiChatPanel compact onClose={() => setOpen(false)} />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
