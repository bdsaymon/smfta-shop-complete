import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import en from "./locales/en.json";
import ar from "./locales/ar.json";
import bn from "./locales/bn.json";

export const SUPPORTED_LANGS = ["bn", "en", "ar"] as const;
export type Lang = (typeof SUPPORTED_LANGS)[number];

if (!i18n.isInitialized) {
  i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      resources: {
        bn: { translation: bn },
        en: { translation: en },
        ar: { translation: ar },
      },
      fallbackLng: "en",
      // Bangladesh is the primary market, so Bengali is the default when the
      // visitor has no stored choice and the browser is not English/Arabic.
      lng: undefined,
      supportedLngs: SUPPORTED_LANGS as unknown as string[],
      interpolation: { escapeValue: false },
      detection: {
        order: ["localStorage", "navigator"],
        caches: ["localStorage"],
        lookupLocalStorage: "lang",
      },
      returnNull: false,
    });
}

export function applyDirection(lang: string) {
  if (typeof document === "undefined") return;
  const dir = lang === "ar" ? "rtl" : "ltr";
  document.documentElement.setAttribute("dir", dir);
  document.documentElement.setAttribute("lang", lang);
}

i18n.on("languageChanged", (lng) => applyDirection(lng));

export default i18n;
