import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/** কম স্টকের প্রোডাক্ট কয়টি — সাইডবার ব্যাজ ও ড্যাশবোর্ড সতর্কতার জন্য।
 * আসল products টেবিল থেকে গোনা হয় (stock <= low_stock_threshold, ডিফল্ট ৫)। */
export function useLowStockCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data } = await (supabase as any)
          .from("products")
          .select("stock,low_stock_threshold")
          .limit(1000);
        if (!active) return;
        const rows = (data ?? []) as { stock: number; low_stock_threshold: number | null }[];
        setCount(
          rows.filter((r) => Number(r.stock ?? 0) <= Number(r.low_stock_threshold ?? 5)).length,
        );
      } catch {
        if (active) setCount(0);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  return count;
}
