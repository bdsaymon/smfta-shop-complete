import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import ar from "./locales/ar.json";
import bn from "./locales/bn.json";

export const SUPPORTED_LANGS = ["bn", "en", "ar"] as const;
export type Lang = (typeof SUPPORTED_LANGS)[number];

const DEFAULT_SSR_LANG: Lang = "en";

function normalizeSupportedLang(raw: string | null | undefined): Lang | null {
  if (!raw) return null;
  const code = raw.trim().toLowerCase().split(/[-_]/)[0] ?? "";
  if (code === "bn" || code === "en" || code === "ar") return code;
  return null;
}

if (!i18n.isInitialized) {
  // Always start with the exact same language on both SSR and initial client
  // hydration so React never hits a text/attribute hydration mismatch.
  // Saved browser/localStorage language is applied cleanly post-hydration via
  // hydrateClientLanguage() in RootComponent's useEffect.
  i18n.use(initReactI18next).init({
    resources: {
      bn: { translation: bn },
      en: { translation: en },
      ar: { translation: ar },
    },
    lng: DEFAULT_SSR_LANG,
    fallbackLng: DEFAULT_SSR_LANG,
    supportedLngs: SUPPORTED_LANGS as unknown as string[],
    interpolation: { escapeValue: false },
    returnNull: false,
  });
}

export function applyDirection(lang: string) {
  if (typeof document === "undefined") return;
  const dir = lang === "ar" ? "rtl" : "ltr";
  document.documentElement.setAttribute("dir", dir);
  document.documentElement.setAttribute("lang", lang);
}

let clientLangHydrated = false;
const postHydrationListeners = new Set<() => void>();

/**
 * Registers a callback to run once the initial route tree (including lazy
 * Suspense child routes) has finished hydrating. If hydration already
 * completed, invokes the callback immediately.
 */
export function subscribePostHydration(cb: () => void): () => void {
  if (clientLangHydrated) {
    cb();
    return () => {};
  }
  postHydrationListeners.add(cb);
  return () => {
    postHydrationListeners.delete(cb);
  };
}

/**
 * Applies the visitor's saved `localStorage("lang")` or browser language
 * strictly after React hydration (including lazy child routes) completes.
 */
export function hydrateClientLanguage() {
  if (typeof window === "undefined" || clientLangHydrated) return;
  clientLangHydrated = true;
  let preferred: Lang | null = null;
  try {
    preferred = normalizeSupportedLang(window.localStorage.getItem("lang"));
  } catch {
    preferred = null;
  }
  if (!preferred && typeof navigator !== "undefined") {
    preferred = normalizeSupportedLang(navigator.language);
  }
  const target = preferred ?? DEFAULT_SSR_LANG;
  applyDirection(target);
  if (i18n.language !== target) {
    void i18n.changeLanguage(target);
  }
  for (const listener of Array.from(postHydrationListeners)) {
    try {
      listener();
    } catch {
      /* ignore listener errors */
    }
  }
  postHydrationListeners.clear();
}

i18n.on("languageChanged", (lng) => {
  applyDirection(lng);
  if (typeof window !== "undefined") {
    const normalized = normalizeSupportedLang(lng);
    if (normalized) {
      try {
        window.localStorage.setItem("lang", normalized);
      } catch {
        /* ignore storage errors */
      }
    }
  }
});

export default i18n;
