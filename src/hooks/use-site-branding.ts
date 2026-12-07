import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type SiteBranding = {
  site_name?: string;
  site_tagline?: string;
  logo_url?: string;
  favicon_url?: string;
  primary_color?: string;
};

const KEYS = ["site_name", "site_tagline", "logo_url", "favicon_url", "primary_color"] as const;

function unwrap(v: any): any {
  if (v && typeof v === "object" && "value" in v) return v.value;
  return v;
}

let cache: SiteBranding | null = null;
const listeners = new Set<(b: SiteBranding) => void>();
let subscribed = false;

/** Seed from SSR so the first paint already has the real brand colour/logo. */
export function seedBranding(b: SiteBranding | null | undefined) {
  if (!b || Object.keys(b).length === 0) return;
  if (!cache) cache = b;
}

async function refresh() {
  const { data } = await supabase
    .from("app_config")
    .select("key,value")
    .in("key", KEYS as unknown as string[]);
  const next: SiteBranding = {};
  for (const row of data ?? []) {
    const v = unwrap((row as any).value);
    if (typeof v === "string" && v) (next as any)[(row as any).key] = v;
  }
  cache = next;
  for (const cb of listeners) cb(next);
}

function ensureSubscribed() {
  if (subscribed) return;
  subscribed = true;
  refresh();
  supabase
    .channel("app_config_branding")
    .on("postgres_changes", { event: "*", schema: "public", table: "app_config" }, () => refresh())
    .subscribe();
}

export function useSiteBranding(): SiteBranding {
  const [b, setB] = useState<SiteBranding>(() => cache ?? {});
  useEffect(() => {
    ensureSubscribed();
    listeners.add(setB);
    if (cache) setB(cache);
    return () => {
      listeners.delete(setB);
    };
  }, []);
  return b;
}
