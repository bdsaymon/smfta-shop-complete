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
        className={`${className} flex items-center gap-2 rounded-full border border-white/10 bg-[#191816] px-4 py-2.5 text-[12.5px] font-semibold text-[#f5f1ea] shadow-[0_12px_28px_rgba(0,0,0,0.35)] transition-transform hover:scale-105`}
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
          <div className="fixed inset-0 z-[9995] flex items-end justify-end p-2.5 sm:p-5">
            <div
              className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
              onClick={() => setOpen(false)}
            />
            <div className="relative flex w-full max-w-[440px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#191816] shadow-[0_24px_60px_rgba(0,0,0,0.6)]">
              <AiChatPanel compact onClose={() => setOpen(false)} />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
