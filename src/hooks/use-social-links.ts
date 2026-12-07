import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type SocialLink = {
  id: string;
  group_name: string;
  platform: string;
  url: string;
  icon: string | null;
  status: string;
  sort_order: number;
};

let cache: SocialLink[] | null = null;
const listeners = new Set<(v: SocialLink[]) => void>();
let subscribed = false;

async function refresh() {
  // M-13 — ৮s-এ ফেল: সোশ্যাল লিংক না পেলে খালি তালিকাই থাকে, ঝুলে নয়।
  try {
    const { data } = await supabase
      .from("social_links")
      .select("id,group_name,platform,url,icon,status,sort_order")
      .eq("status", "active")
      .order("sort_order", { ascending: true })
      .abortSignal(AbortSignal.timeout(8000));
    const rows = ((data ?? []) as SocialLink[]).filter((r) => Boolean(r.url?.trim()));
    cache = rows;
    for (const cb of listeners) cb(rows);
  } catch {
    // ফেল করলে আগের ক্যাশ (বা খালি তালিকা) থাকে — সোশ্যাল লিংক ছাড়া
    // পেজ আটকে থাকবে না।
  }
}

function ensureSubscribed() {
  if (subscribed) return;
  subscribed = true;
  refresh();
  supabase
    .channel("social_links_public")
    .on("postgres_changes", { event: "*", schema: "public", table: "social_links" }, () =>
      refresh(),
    )
    .subscribe();
}

export function useSocialLinks(): SocialLink[] {
  const [rows, setRows] = useState<SocialLink[]>(() => cache ?? []);
  useEffect(() => {
    ensureSubscribed();
    listeners.add(setRows);
    if (cache) setRows(cache);
    return () => {
      listeners.delete(setRows);
    };
  }, []);
  return rows;
}
