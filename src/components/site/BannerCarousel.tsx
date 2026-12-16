import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import { supabase } from "@/lib/db";
import { JINESHOP_BANNERS } from "./product-art";

type BannerSlide = {
  src: string;
  fallback: string;
  alt: string;
  subtitle?: string;
  cta?: string;
  link: string;
};

function enrichWithDefaults(slide: {
  src: string;
  fallback: string;
  alt: string;
  link: string;
}): BannerSlide {
  const match = JINESHOP_BANNERS.find(
    (b) => b.image_url === slide.src || b.link_url === slide.link,
  );
  return {
    ...slide,
    subtitle: match?.subtitle,
    cta: match?.cta,
  };
}

async function fetchLiveBanners(): Promise<BannerSlide[]> {
  const { data, error } = await supabase
    .from("sliders")
    .select("title,image_url,link,status,sort_order")
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    .abortSignal(AbortSignal.timeout(8000));
  if (error) throw error;
  return (data ?? [])
    .map((row: any) =>
      enrichWithDefaults({
        src: (row.image_url ?? "").trim(),
        fallback: "/images/banners/smfta-gaming.jpg",
        alt: (row.title || "SMFTA SHOP").replace(/JineShop|JIN ESHOP|MSFTA SHOP/gi, "SMFTA SHOP"),
        link: row.link || "/topup/free-fire-bd",
      }),
    )
    .filter((row: BannerSlide) => row.src && !row.src.startsWith("/storage/v1/object/public/"));
}

export function BannerCarousel() {
  const [api, setApi] = useState<CarouselApi | null>(null);
  const [current, setCurrent] = useState(0);
  const [useFallback, setUseFallback] = useState<Record<string, boolean>>({});
  const queryClient = useQueryClient();
  const { data: liveBanners = [] } = useQuery({
    queryKey: ["live-home-sliders"],
    queryFn: fetchLiveBanners,
    staleTime: 3 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const defaultBanners: BannerSlide[] = JINESHOP_BANNERS.map((b) => ({
    src: b.image_url,
    fallback: b.fallback_url,
    alt: b.title,
    subtitle: b.subtitle,
    cta: b.cta,
    link: b.link_url || "/topup/free-fire-bd",
  }));

  const activeBanners = liveBanners.length > 0 ? liveBanners : defaultBanners;

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setCurrent(api.selectedScrollSnap());
    onSelect();
    api.on("select", onSelect);
    const id = setInterval(() => api.scrollNext(), 5500);
    return () => {
      clearInterval(id);
      api.off("select", onSelect);
    };
  }, [api]);

  useEffect(() => {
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
      <div className="group relative overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#0F172A] sm:rounded-2xl">
        <Carousel opts={{ loop: true, align: "start" }} setApi={setApi}>
          <CarouselContent className="-ml-0">
            {activeBanners.map((b, i) => {
              const imgSrc = useFallback[b.src] ? b.fallback : b.src;
              const isExternal = /^https?:\/\//i.test(b.link);
              const slideVisual = (
                <div className="relative aspect-[16/7.4] w-full overflow-hidden sm:aspect-[16/5.4]">
                  <img
                    src={imgSrc}
                    alt={b.alt}
                    width={1200}
                    height={405}
                    onError={() => {
                      if (!useFallback[b.src]) {
                        setUseFallback((prev) => ({ ...prev, [b.src]: true }));
                      }
                    }}
                    className="h-full w-full object-cover object-center"
                    loading={i === 0 ? "eager" : "lazy"}
                    decoding="async"
                    fetchPriority={i === 0 ? "high" : "auto"}
                  />
                  {/* Scrim for guaranteed caption contrast */}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0B1020]/90 via-[#0B1020]/50 to-transparent" />
                  <div className="absolute inset-y-0 left-0 flex max-w-[82%] flex-col justify-center px-4 sm:max-w-[60%] sm:px-8">
                    <span className="text-[10px] font-black uppercase tracking-[0.16em] text-amber-300 sm:text-xs">
                      SMFTA SHOP
                    </span>
                    <h2 className="mt-1 line-clamp-2 text-base font-black leading-tight tracking-tight text-white sm:text-2xl md:text-3xl">
                      {b.alt}
                    </h2>
                    {b.subtitle && (
                      <p className="mt-1 hidden line-clamp-2 text-xs text-slate-200 sm:block sm:text-sm">
                        {b.subtitle}
                      </p>
                    )}
                    <span className="mt-2.5 inline-flex w-fit items-center gap-1.5 rounded-lg bg-[#ED1C24] px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#DC2626] sm:mt-4 sm:px-4 sm:py-2 sm:text-xs">
                      {b.cta || "অর্ডার করুন"}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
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
                      {slideVisual}
                    </a>
                  ) : (
                    <Link to={b.link as any} className="block overflow-hidden">
                      {slideVisual}
                    </Link>
                  )}
                </CarouselItem>
              );
            })}
          </CarouselContent>
        </Carousel>

        {/* Desktop Prev/Next Controls */}
        {activeBanners.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => api?.scrollPrev()}
              aria-label="Previous banner"
              className="absolute left-3 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white opacity-0 transition hover:bg-black/70 group-hover:opacity-100 sm:grid"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => api?.scrollNext()}
              aria-label="Next banner"
              className="absolute right-3 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white opacity-0 transition hover:bg-black/70 group-hover:opacity-100 sm:grid"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </>
        )}

        {/* Bottom dot indicators */}
        <div className="absolute bottom-2.5 right-3 z-10 flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 sm:bottom-3 sm:right-5">
          {activeBanners.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              onClick={() => api?.scrollTo(i)}
              className={`h-1.5 rounded-full transition-all ${
                i === current ? "w-5 bg-white" : "w-1.5 bg-white/55"
              }`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
