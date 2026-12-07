// v9 — catalog loading / error states use the shared shimmer + state
// language, so a loading shop never shows a blank white page. The
// skeleton mirrors the real grid (square art + title lines) so the
// layout does not jump when products arrive.
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonCard } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/state";

/** Placeholder grid shown while the catalog loads — keeps the layout from jumping. */
export function CatalogSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="space-y-8" aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }).map((_, r) => (
        <section key={r} className="container mx-auto px-4 py-7 sm:py-10">
          <Skeleton className="mx-auto mb-5 h-7 w-48 sm:mb-7" />
          <div className="grid auto-rows-fr grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-4 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((__, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Friendly error with a retry button when the catalog request fails. */
export function CatalogError({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="container mx-auto px-4 py-12">
      <div className="mx-auto max-w-sm rounded-2xl border bg-card shadow-sm">
        <ErrorState
          title="Couldn't load the catalog"
          description="Please check your connection and try again."
          action={
            onRetry ? (
              <Button onClick={onRetry} variant="outline" className="gap-2 active:scale-[0.98]">
                <RefreshCw className="h-4 w-4" /> Try again
              </Button>
            ) : undefined
          }
        />
      </div>
    </div>
  );
}
