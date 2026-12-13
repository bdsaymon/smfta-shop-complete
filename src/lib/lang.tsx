import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { subscribePostHydration } from "@/i18n";

export type Lang = "bn" | "en";
type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  toggle: () => void;
  t: (bn: string, en: string) => string;
  pick: (s: string) => string;
};

const LangContext = createContext<Ctx | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("bn");

  useEffect(() => {
    return subscribePostHydration(() => {
      try {
        const v = window.localStorage.getItem("panel-lang");
        if (v === "bn" || v === "en") setLangState(v);
      } catch {}
    });
  }, []);

  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      window.localStorage.setItem("panel-lang", l);
    } catch {}
    if (typeof document !== "undefined") document.documentElement.lang = l;
  };

  const t = (bn: string, en: string) => (lang === "bn" ? bn : en);

  /**
   * Splits a "বাংলা / English" style string on " / " and returns the side
   * matching the current language. Falls back to the whole string if no split.
   */
  const pick = (s: string) => {
    if (!s || typeof s !== "string") return s;
    const idx = s.indexOf(" / ");
    if (idx === -1) return s;
    const bn = s.slice(0, idx).trim();
    const en = s.slice(idx + 3).trim();
    if (!bn || !en) return s;
    return lang === "bn" ? bn : en;
  };

  return (
    <LangContext.Provider
      value={{ lang, setLang, toggle: () => setLang(lang === "bn" ? "en" : "bn"), t, pick }}
    >
      {children}
    </LangContext.Provider>
  );
}

export function useDateMask() {
  const { lang } = useLang();
  return {
    now: () => {
      const d = new Date();
      return lang === "bn"
        ? `${d.getDate()} ${["জানু", "ফেব্রু", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্ট", "অক্টো", "নভে", "ডিসে"][d.getMonth()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
        : `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    },
  };
}

export function useLang() {
  const ctx = useContext(LangContext);
  if (!ctx) {
    // Safe fallback so SSR / tests don't crash
    return {
      lang: "bn" as Lang,
      setLang: () => {},
      toggle: () => {},
      t: (bn: string) => bn,
      pick: (s: string) => (s.includes(" / ") ? s.split(" / ")[0] : s),
    };
  }
  return ctx;
}

export function LangToggle({ className = "" }: { className?: string }) {
  const { lang, setLang } = useLang();
  return (
    <div
      className={`inline-flex items-center rounded-full bg-white/60 p-0.5 text-[11px] font-bold ${className}`}
    >
      <button
        onClick={() => setLang("bn")}
        className={`rounded-full px-2.5 py-1 transition-all ${lang === "bn" ? "bg-ink text-white shadow-ink" : "text-muted-foreground hover:text-foreground"}`}
        aria-pressed={lang === "bn"}
      >
        বাং
      </button>
      <button
        onClick={() => setLang("en")}
        className={`rounded-full px-2.5 py-1 transition-all ${lang === "en" ? "bg-ink text-white shadow-ink" : "text-muted-foreground hover:text-foreground"}`}
        aria-pressed={lang === "en"}
      >
        EN
      </button>
    </div>
  );
}
