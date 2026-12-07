import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Multi-shard realtime: subscribes to the primary DB via the browser client.
 * (Extra shards are subscribed server-side; the primary channel receives their
 * broadcasted change events. Kept as a thin wrapper so components can migrate
 * from useAdminRealtime without an API break.)
 */
export function useMultiShardRealtime(tables: string[], onChange: () => void) {
  const cb = useRef(onChange);
  cb.current = onChange;
  const key = tables.join("|");
  useEffect(() => {
    if (!tables.length) return;
    const ch = supabase.channel(`multi-${key}-${Math.random().toString(36).slice(2)}`);
    for (const t of tables) {
      ch.on("postgres_changes", { event: "*", schema: "public", table: t }, () => cb.current?.());
    }
    ch.subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [key]);
}
