import { useEffect, useLayoutEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ExternalLink, X } from "lucide-react";

const DISMISS_KEY = "bd_notice_dismissed_v1";
const CACHE_KEY = "bd_notice_cfg_v1";

const KEYS = [
  "bd_site_url",
  "country_gate_enabled",
  "country_gate_bd_note",
  "country_gate_bd_button",
];

const unwrap = (v: any) => (v && typeof v === "object" && "value" in v ? v.value : v);

/**
 * Slim top notice banner (replaces the old full-screen country chooser):
 * visitors from Bangladesh tap it to jump to the BD store.
 */
export function CountryNotice() {
  const [cfg, setCfg] = useState<Record<string, any>>({});
  const [hidden, setHidden] = useState(true);

  // Restore the cached config before the first paint so returning visitors
  // don't get a layout shift when the banner appears.
  useLayoutEffect(() => {
    try {
      setHidden(localStorage.getItem(DISMISS_KEY) === "1");
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) setCfg(JSON.parse(cached));
    } catch {
      setHidden(false);
    }
  }, []);

  useEffect(() => {
    supabase
      .from("app_config")
      .select("key,value")
      .in("key", KEYS)
      .then(({ data }) => {
        const m: Record<string, any> = {};
        for (const r of data ?? []) m[r.key] = unwrap((r as any).value);
        setCfg(m);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(m));
        } catch {}
      });
  }, []);

  const enabled = cfg.country_gate_enabled !== false && cfg.country_gate_enabled !== "false";
  const raw = String(cfg.bd_site_url || "").trim();
  const href = raw ? (/^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`) : "";

  if (hidden || !enabled || !href) return null;

  return (
    <div className="w-full max-w-full border-b border-success/25 bg-success/10">
      <div className="container mx-auto flex max-w-full items-center gap-2 px-3 py-2 sm:px-4">
        <a
          href={href}
          className="flex min-w-0 flex-1 items-center gap-2 text-[12px] font-bold text-success sm:text-sm"
        >
          <span className="text-base leading-none">🇧🇩</span>
          <span className="truncate">
            {cfg.country_gate_bd_button || "Bangladesh? Click here for the BD website"}
          </span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
        </a>
        <button
          type="button"
          aria-label="Dismiss notice"
          onClick={() => {
            try {
              localStorage.setItem(DISMISS_KEY, "1");
            } catch {}
            setHidden(true);
          }}
          className="shrink-0 rounded-md p-1 text-success/70 transition hover:bg-success/15 hover:text-success"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
