import { useCallback, useEffect, useState } from "react";
import { Download, X, Info, CheckCircle2 } from "lucide-react";
import { JineShopMark } from "./product-art";

type PromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function triggerSmftaInstall() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("smfta:trigger-install"));
}

function manualHint(ua: string) {
  const ios = /iPhone|iPad|iPod/.test(ua);
  if (ios) return "Safari-তে Share বাটন চাপুন, তারপর “Add to Home Screen” বেছে নিন — SMFTA SHOP অ্যাপ ইনস্টল হয়ে যাবে।";
  if (/Firefox/.test(ua)) return "ব্রাউজারের মেনু থেকে “Install” অথবা “Add to Home screen” বেছে নিন।";
  if (/SamsungBrowser/.test(ua)) return "মেনু থেকে “Add page to” → “Home screen” বেছে নিন।";
  if (/Edg\//.test(ua)) return "Edge ব্রাউজারের মেনু থেকে “Apps” → “Install this site as an app” বেছে নিন।";
  return "ব্রাউজারের অ্যাড্রেস বার বা মেনু (⋮) থেকে “Install app” / “Add to Home screen” বেছে নিন।";
}

export function InstallAppBar() {
  const [deferred, setDeferred] = useState<PromptEvent | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [hint, setHint] = useState("");

  const install = useCallback(async () => {
    setModalOpen(true);
    if (deferred) {
      try {
        await deferred.prompt();
        const choice = await deferred.userChoice;
        if (choice?.outcome === "accepted") {
          setModalOpen(false);
        }
      } catch {
        // Keep helpful modal open if native prompt is dismissed or blocked
      }
      setDeferred(null);
    }
  }, [deferred]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setHint(manualHint(window.navigator.userAgent));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as PromptEvent);
    };
    const onInstalled = () => {
      setModalOpen(false);
      setDeferred(null);
    };
    const onTriggerInstall = () => {
      void install();
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("smfta:trigger-install", onTriggerInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("smfta:trigger-install", onTriggerInstall);
    };
  }, [install]);

  if (!modalOpen) return null;

  return (
    <div
      data-testid="smfta-install-help-modal"
      role="dialog"
      aria-label="Install SMFTA SHOP App"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px] animate-in fade-in duration-200"
      onClick={() => setModalOpen(false)}
    >
      <div
        className="relative w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Close install dialog"
          onClick={() => setModalOpen(false)}
          className="absolute top-3.5 right-3.5 rounded-full p-1.5 text-[#6B7280] transition hover:bg-[#F3F4F6] hover:text-[#111827]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3.5">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#EEF2FF] ring-1 ring-[#C7D2FE]">
            <JineShopMark className="h-8 w-8" />
          </div>
          <div>
            <div className="text-base font-black text-[#1E1B4B]">
              SMFTA SHOP Mobile App
            </div>
            <p className="text-xs text-[#6B7280]">
              ২ সেকেন্ডে ইনস্ট্যান্ট টপ-আপ ও অর্ডার ট্র্যাকিং
            </p>
          </div>
        </div>

        <div
          data-testid="install-manual-hint"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-indigo-100 bg-indigo-50/70 p-3.5 text-xs leading-relaxed font-medium text-[#1E1B4B]"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" />
          <span>{hint}</span>
        </div>

        <div className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>ফ্রি ইনস্টল • কোনো অতিরিক্ত স্টোরেজ লাগে না</span>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          {deferred && (
            <button
              type="button"
              onClick={() => void install()}
              data-testid="install-app-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E1B4B] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#312E81]"
            >
              <Download className="h-3.5 w-3.5" />
              এখনই ইনস্টল করুন
            </button>
          )}
          <button
            type="button"
            onClick={() => setModalOpen(false)}
            className="rounded-xl border border-slate-200 bg-slate-100 px-4 py-2 text-xs font-bold text-[#1E1B4B] transition hover:bg-slate-200"
          >
            ঠিক আছে
          </button>
        </div>
      </div>
    </div>
  );
}
