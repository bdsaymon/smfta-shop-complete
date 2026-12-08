import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import { supabase } from "@/integrations/supabase/client";
import { supabaseConfigError } from "@/lib/supabase-env";

async function fetchLiveBanners() {
  const { data, error } = await supabase
    .from("sliders")
    .select("title,image_url,link,status,sort_order")
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    // Item 6 — M-13 pattern: without a timeout this query hangs forever on
    // a slow/unreachable Supabase and the loading skeleton stays on screen
    // as a big blank box above the hero. 8s, then error → no live banners.
    .abortSignal(AbortSignal.timeout(8000));
  if (error) throw error;
  return (data ?? [])
    .filter((row) => row.image_url?.trim())
    .map((row) => ({
      src: row.image_url!.trim(),
      alt: row.title || "SMFTA SHOP banner",
      link: row.link || "#",
    }));
}

export function BannerCarousel() {
  const [api, setApi] = useState<CarouselApi | null>(null);
  const [current, setCurrent] = useState(0);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const queryClient = useQueryClient();
  const { data: liveBanners = [], isLoading } = useQuery({
    queryKey: ["live-home-sliders"],
    queryFn: fetchLiveBanners,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    // Item 6 — no Supabase configured means there can be no live banners:
    // don't fetch at all, don't show the skeleton — the hardcoded hero
    // below is the fallback (the home page already shows the honest
    // "Supabase সংযোগ সেট করা হয়নি" banner in this case).
    enabled: !supabaseConfigError,
  });
  const activeBanners = liveBanners.filter((b) => !broken[b.src]);

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setCurrent(api.selectedScrollSnap());
    onSelect();
    api.on("select", onSelect);
    const id = setInterval(() => api.scrollNext(), 4500);
    return () => {
      clearInterval(id);
      api.off("select", onSelect);
    };
  }, [api]);

  useEffect(() => {
    if (supabaseConfigError) return;
    const channel = supabase
      .channel(`home-sliders-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "sliders" }, () => {
        queryClient.invalidateQueries({ queryKey: ["live-home-sliders"] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  if (!activeBanners.length) {
    // Reserve the exact banner height while loading so nothing shifts below it.
    if (!isLoading) return null;
    return (
      <section className="container mx-auto px-4 pt-4">
        <div className="aspect-[16/6] w-full animate-pulse overflow-hidden rounded-lg border bg-muted sm:aspect-[16/5]" />
        <div className="mt-3 h-1.5" />
      </section>
    );
  }

  return (
    <section className="container mx-auto px-4 pt-4">
      <Carousel opts={{ loop: true, align: "start" }} setApi={setApi}>
        <CarouselContent className="-ml-0">
          {activeBanners.map((b, i) => (
            <CarouselItem key={i} className="pl-0 basis-full">
              <div className="overflow-hidden rounded-lg border bg-muted">
                <img
                  src={b.src}
                  alt={b.alt}
                  width={1200}
                  height={375}
                  onError={() => setBroken((prev) => ({ ...prev, [b.src]: true }))}
                  className="aspect-[16/6] w-full object-cover object-center sm:aspect-[16/5]"
                  loading={i === 0 ? "eager" : "lazy"}
                  decoding="async"
                  fetchPriority={i === 0 ? "high" : "auto"}
                />
              </div>
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>
      <div className="mt-3 flex justify-center gap-1.5">
        {activeBanners.map((_, i) => (
          <button
            key={i}
            aria-label={`Go to slide ${i + 1}`}
            onClick={() => api?.scrollTo(i)}
            className={`h-1.5 rounded-full transition-all ${
              i === current ? "w-6 bg-primary" : "w-1.5 bg-muted-foreground/40"
            }`}
          />
        ))}
      </div>
    </section>
  );
}
