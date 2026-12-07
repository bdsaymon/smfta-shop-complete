import { useEffect, useState } from "react";
import { Download, X, Info } from "lucide-react";

type PromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "msfta-install-dismissed";
const INSTALLED_KEY = "msfta-install-done";

function isStandalone() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: fullscreen)").matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

/** Browser-specific manual steps when no native install prompt is available. */
function manualHint(ua: string) {
  const ios = /iPhone|iPad|iPod/.test(ua);
  if (ios) return "Tap Share, then “Add to Home Screen” to install MSFTA SHOP.";
  if (/Firefox/.test(ua)) return "Open the browser menu, then “Install” / “Add to Home screen”.";
  if (/OPR|Opera/.test(ua)) return "Open the Opera menu, then “Add to home screen”.";
  if (/SamsungBrowser/.test(ua)) return "Open the menu, then “Add page to” → “Home screen”.";
  if (/Edg\//.test(ua)) return "Open the Edge menu, then “Apps” → “Install this site as an app”.";
  return "Open your browser menu and choose “Install app” / “Add to Home screen”.";
}

/** Top install bar — native prompt when supported, manual instructions otherwise. */
export function InstallPrompt() {
  const [deferred, setDeferred] = useState<PromptEvent | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [hint, setHint] = useState("");
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isStandalone()) return;
    if (localStorage.getItem(INSTALLED_KEY) === "1") return;
    if (localStorage.getItem(DISMISS_KEY) === "1") return;

    setHidden(false);
    setHint(manualHint(window.navigator.userAgent));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as PromptEvent);
    };
    const onInstalled = () => {
      localStorage.setItem(INSTALLED_KEY, "1");
      setHidden(true);
      setDeferred(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    const mq = window.matchMedia?.("(display-mode: standalone)");
    const onMode = () => {
      if (isStandalone()) onInstalled();
    };
    mq?.addEventListener?.("change", onMode);

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      mq?.removeEventListener?.("change", onMode);
    };
  }, []);

  if (hidden) return null;

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, "1");
    setHidden(true);
  };

  const install = async () => {
    if (deferred) {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      if (choice?.outcome === "accepted") {
        localStorage.setItem(INSTALLED_KEY, "1");
        setHidden(true);
      }
      setDeferred(null);
      return;
    }
    setShowManual((v) => !v);
  };

  return (
    <div
      className="fixed inset-x-0 z-50 bg-foreground text-background shadow-[0_-6px_20px_-8px_hsl(0_0%_0%/0.4)]"
      style={{ bottom: "calc(env(safe-area-inset-bottom) + 4.25rem)" }}
    >
      <div className="container mx-auto flex items-center gap-2 px-3 py-2">
        <Download className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold">
          Install the MSFTA SHOP app — faster access, home screen icon
        </span>
        <button
          type="button"
          onClick={install}
          className="shrink-0 rounded-md bg-background px-3 py-1 text-xs font-bold text-foreground transition active:scale-95"
        >
          {deferred ? "Install" : "How to install"}
        </button>
        <button type="button" aria-label="Dismiss install banner" onClick={dismiss} className="p-1">
          <X className="h-4 w-4" />
        </button>
      </div>
      {showManual && !deferred && (
        <div className="container mx-auto flex items-start gap-2 px-3 pb-2 text-[11px] leading-relaxed text-background/85">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{hint}</span>
        </div>
      )}
    </div>
  );
}
