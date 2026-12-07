import { useEffect, useState } from "react";
import { Download, X, Info } from "lucide-react";
import { MSFTA_MASCOT } from "./product-art";

type PromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "msfta-install-bar-dismissed-v6";

function manualHint(ua: string) {
  const ios = /iPhone|iPad|iPod/.test(ua);
  if (ios) return "Share চাপুন, তারপর “Add to Home Screen” — MSFTA SHOP ইনস্টল হয়ে যাবে।";
  if (/Firefox/.test(ua)) return "ব্রাউজারের মেনু থেকে “Install” / “Add to Home screen” বেছে নিন।";
  if (/SamsungBrowser/.test(ua)) return "মেনু থেকে “Add page to” → “Home screen” বেছে নিন।";
  if (/Edg\//.test(ua)) return "Edge মেনু থেকে “Apps” → “Install this site as an app” বেছে নিন।";
  return "ব্রাউজারের মেনু থেকে “Install app” / “Add to Home screen” বেছে নিন।";
}

/**
 * v7 — Install App bar, two layouts sharing one dismiss state:
 * DESKTOP = white rounded card in the page flow above the footer (app icon
 * left, heading + grey subtext, black Install button, X dismiss).
 * MOBILE = red bar fixed above the bottom nav (as in the phone screenshots).
 */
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
    <>
      {/* Desktop: white rounded card in the flow above the footer */}
      <div className="mx-auto mt-12 hidden w-full max-w-[1200px] px-4 sm:block">
        <div className="flex items-center gap-4 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_3px_rgb(17_24_39/0.06)]">
          <img
            src={MSFTA_MASCOT}
            alt=""
            className="h-12 w-12 shrink-0 rounded-xl object-cover ring-1 ring-[#E5E7EB]"
          />
          <div className="min-w-0 flex-1">
            <div className="text-base font-black text-[#111827]">Install App</div>
            <p className="mt-0.5 truncate text-sm text-[#6B7280]">
              MSFTA SHOP অ্যাপ হিসেবে ইনস্টল করুন — দ্রুত অর্ডার করুন, যেকোনো সময়।
            </p>
            {showManual && !deferred && (
              <p className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-[#6B7280]">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {hint}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void install()}
            className="shrink-0 rounded-full bg-[#111827] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-black active:scale-95"
          >
            Install
          </button>
          <button
            type="button"
            aria-label="Dismiss install banner"
            onClick={dismiss}
            className="shrink-0 rounded-full p-1.5 text-[#6B7280] transition hover:bg-[#F3F4F6] hover:text-[#111827]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Mobile: red bar fixed above the bottom nav */}
      <div
        className="fixed inset-x-0 z-40 bg-[#ED1C24] text-white shadow-[0_-6px_20px_-8px_rgb(0_0_0/0.4)] sm:hidden"
        style={{ bottom: "calc(env(safe-area-inset-bottom) + 4.5rem)" }}
      >
        <div className="mx-auto flex max-w-lg items-center gap-2 px-3 py-2.5">
          <Download className="h-5 w-5 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-sm font-bold">Install App</span>
          <button
            type="button"
            onClick={() => void install()}
            className="shrink-0 rounded-lg bg-white px-4 py-1.5 text-sm font-bold text-[#111827] shadow-sm transition active:scale-95"
          >
            Install
          </button>
          <button type="button" aria-label="Dismiss install banner" onClick={dismiss} className="shrink-0 p-1">
            <X className="h-5 w-5" />
          </button>
        </div>
        {showManual && !deferred && (
          <div className="mx-auto flex max-w-lg items-start gap-2 px-3 pb-2.5 text-xs leading-relaxed text-white/90">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{hint}</span>
          </div>
        )}
      </div>
    </>
  );
}
