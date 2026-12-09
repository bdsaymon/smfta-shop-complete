import { useEffect, useState } from "react";
import { Download, X, Info } from "lucide-react";
import { JineShopMark } from "./product-art";

type PromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "jineshop-install-bar-dismissed-v1";

function manualHint(ua: string) {
  const ios = /iPhone|iPad|iPod/.test(ua);
  if (ios) return "Share চাপুন, তারপর “Add to Home Screen” — SMFTA SHOP ইনস্টল হয়ে যাবে।";
  if (/Firefox/.test(ua)) return "ব্রাউজারের মেনু থেকে “Install” / “Add to Home screen” বেছে নিন।";
  if (/SamsungBrowser/.test(ua)) return "মেনু থেকে “Add page to” → “Home screen” বেছে নিন।";
  if (/Edg\//.test(ua)) return "Edge মেনু থেকে “Apps” → “Install this site as an app” বেছে নিন।";
  return "ব্রাউজারের মেনু থেকে “Install app” / “Add to Home screen” বেছে নিন।";
}

export function InstallAppBar() {
  const [deferred, setDeferred] = useState<PromptEvent | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [hint, setHint] = useState("");
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true
    )
      return;
    try {
      if (localStorage.getItem(DISMISS_KEY) === "1") return;
    } catch {
      /* ignore */
    }
    setHidden(false);
    setHint(manualHint(window.navigator.userAgent));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as PromptEvent);
    };
    const onInstalled = () => {
      try {
        localStorage.setItem(DISMISS_KEY, "1");
      } catch {
        /* ignore */
      }
      setHidden(true);
      setDeferred(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (hidden) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* ignore */
    }
    setHidden(true);
  };

  const install = async () => {
    if (deferred) {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      if (choice?.outcome === "accepted") {
        try {
          localStorage.setItem(DISMISS_KEY, "1");
        } catch {
          /* ignore */
        }
        setHidden(true);
      }
      setDeferred(null);
      return;
    }
    setShowManual((v) => !v);
  };

  return (
    <div className="mx-auto mt-6 w-full max-w-[1200px] px-3 sm:mt-10 sm:px-4">
      <div className="flex items-center gap-3 rounded-xl border border-[#E5E7EB] bg-white p-3 shadow-2xs sm:gap-4 sm:rounded-2xl sm:p-4">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#EEF2FF] ring-1 ring-[#C7D2FE] sm:h-12 sm:w-12 sm:rounded-xl">
          <JineShopMark className="h-7 w-7 sm:h-8 sm:w-8" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-black text-[#1E1B4B] sm:text-base">
            Download Our Mobile App
          </div>
          <p className="mt-0.5 truncate text-[11px] text-[#6B7280] sm:text-sm">
            SMFTA SHOP অ্যাপ হিসেবে ইনস্টল করুন — ২ সেকেন্ডে টপ-আপ করুন।
          </p>
          {showManual && !deferred && (
            <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-relaxed text-[#6B7280] sm:text-xs">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {hint}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => void install()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#1E1B4B] px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-[#312E81] active:scale-95 sm:px-5 sm:py-2.5 sm:text-sm"
        >
          <Download className="h-3.5 w-3.5" />
          Install
        </button>
        <button
          type="button"
          aria-label="Dismiss install banner"
          onClick={dismiss}
          className="shrink-0 rounded-full p-1 text-[#6B7280] transition hover:bg-[#F3F4F6] hover:text-[#111827] sm:p-1.5"
        >
          <X className="h-4 w-4 sm:h-5 sm:w-5" />
        </button>
      </div>
    </div>
  );
}
