import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

export function useAdminRealtime(tables: string[], onChange: () => void) {
  const cb = useRef(onChange);
  cb.current = onChange;

  const key = tables.join("|");

  useEffect(() => {
    if (!tables.length) return;
    const channel = supabase.channel(`admin-live-${key}-${Math.random().toString(36).slice(2)}`);
    for (const table of tables) {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, () => cb.current?.());
    }
    channel.subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [key]);
}
