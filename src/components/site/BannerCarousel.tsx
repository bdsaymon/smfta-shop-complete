import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import { supabase } from "@/integrations/supabase/client";
import { supabaseConfigError } from "@/lib/supabase-env";
import { JINESHOP_BANNERS } from "./product-art";

async function fetchLiveBanners() {
  const { data, error } = await supabase
    .from("sliders")
    .select("title,image_url,link,status,sort_order")
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    .abortSignal(AbortSignal.timeout(8000));
  if (error) throw error;
  return (data ?? [])
    .map((row) => ({
      src: (row.image_url ?? "").trim(),
      fallback: "/images/products/ff-banner-wide.webp",
      alt: (row.title || "JineShop banner").replace(/SMFTA SHOP|MSFTA SHOP/gi, "JineShop"),
      link: row.link || "/topup/free-fire-bd",
    }))
    .filter((row) => row.src && !row.src.startsWith("/storage/v1/object/public/"));
}

export function BannerCarousel() {
  const [api, setApi] = useState<CarouselApi | null>(null);
  const [current, setCurrent] = useState(0);
  const [useFallback, setUseFallback] = useState<Record<string, boolean>>({});
  const queryClient = useQueryClient();
  const { data: liveBanners = [] } = useQuery({
    queryKey: ["live-home-sliders"],
    queryFn: fetchLiveBanners,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    enabled: !supabaseConfigError,
  });

  const defaultBanners = JINESHOP_BANNERS.map((b) => ({
    src: b.image_url,
    fallback: b.fallback_url,
    alt: b.title,
    link: b.link_url || "/topup/free-fire-bd",
  }));

  const activeBanners = liveBanners.length > 0 ? liveBanners : defaultBanners;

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
    return null;
  }

  return (
    <section className="mx-auto w-full max-w-[1200px] px-3 pt-2.5 sm:px-4 sm:pt-4">
      <div className="relative overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-2xs sm:rounded-2xl">
        <Carousel opts={{ loop: true, align: "start" }} setApi={setApi}>
          <CarouselContent className="-ml-0">
            {activeBanners.map((b, i) => {
              const imgSrc = useFallback[b.src] ? b.fallback : b.src;
              const isExternal = /^https?:\/\//i.test(b.link);
              const imgEl = (
                <img
                  src={imgSrc}
                  alt={b.alt}
                  width={1200}
                  height={400}
                  onError={() => {
                    if (!useFallback[b.src]) {
                      setUseFallback((prev) => ({ ...prev, [b.src]: true }));
                    }
                  }}
                  className="aspect-[16/6.2] w-full object-cover object-center sm:aspect-[16/5.2]"
                  loading={i === 0 ? "eager" : "lazy"}
                  decoding="async"
                  fetchPriority={i === 0 ? "high" : "auto"}
                />
              );

              return (
                <CarouselItem key={`${b.src}-${i}`} className="basis-full pl-0">
                  {isExternal ? (
                    <a
                      href={b.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block overflow-hidden"
                    >
                      {imgEl}
                    </a>
                  ) : (
                    <Link to={b.link as any} className="block overflow-hidden">
                      {imgEl}
                    </Link>
                  )}
                </CarouselItem>
              );
            })}
          </CarouselContent>
        </Carousel>

        {/* Bottom dot indicators inside the banner like JineShop */}
        <div className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/35 px-2.5 py-1 backdrop-blur-2xs">
          {activeBanners.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              onClick={() => api?.scrollTo(i)}
              className={`h-1.5 rounded-full transition-all ${
                i === current ? "w-5 bg-white" : "w-1.5 bg-white/60"
              }`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
