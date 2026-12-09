import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/db";

type OrderRow = { id: string; status: string; created_at: string };

/**
 * The signed-in user's orders, kept live with Supabase Realtime.
 *
 * - Initial load via a normal query (Row Level Security limits it to the user's own rows).
 * - INSERT / UPDATE / DELETE events are applied straight from the realtime payload, so an
 *   admin completing an order is reflected instantly — no refresh, no refetch storm.
 * - After a dropped connection comes back, the list is reloaded once to catch missed events.
 * - Users have no UPDATE permission on orders; this hook is read-only by design.
 */
export function useUserOrders<Row extends OrderRow>(
  userId: string | null | undefined,
  onStatusChange?: (order: Row, previousStatus: string | undefined) => void,
) {
  const [orders, setOrders] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const statusCb = useRef(onStatusChange);
  statusCb.current = onStatusChange;

  const load = useCallback(async () => {
    if (!userId) return;
    const { data, error: err } = await supabase
      .from("orders")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      // M-13 — ৮s-এ ফেল: অর্ডার না পেলে এরর স্টেট দেখায়, চিরতরে স্পিনার নয়।
      .abortSignal(AbortSignal.timeout(8000));
    if (err) {
      setError(err.message || "Could not load your orders.");
      setOrders((prev) => prev ?? []);
      return;
    }
    setError(null);
    setOrders((data ?? []) as unknown as Row[]);
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setOrders(null);
      return;
    }
    void load();

    let subscribedOnce = false;
    const channel = supabase
      .channel(`orders-user-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders", filter: `user_id=eq.${userId}` },
        (payload: any) => {
          if (payload?.eventType === "DELETE") {
            const oldId = (payload.old as { id?: string } | undefined)?.id;
            if (oldId) setOrders((prev) => (prev ? prev.filter((o) => o.id !== oldId) : prev));
            return;
          }
          const row = payload?.new as Row | undefined;
          if (!row?.id) {
            void load();
            return;
          }
          setOrders((prev) => {
            const list = prev ?? [];
            const idx = list.findIndex((o) => o.id === row.id);
            if (idx === -1) {
              return [row, ...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
            }
            const previous = list[idx];
            if (payload.eventType === "UPDATE" && previous.status !== row.status) {
              statusCb.current?.(row, previous.status);
            }
            const next = list.slice();
            next[idx] = { ...previous, ...row };
            return next;
          });
        },
      )
      .subscribe((status: string) => {
        if (status === "SUBSCRIBED") {
          // Reconnected after a drop → resync once so no update is missed.
          if (subscribedOnce) void load();
          subscribedOnce = true;
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, load]);

  return { orders, error, reload: load };
}
