// v9 — shimmer skeletons (layout-matching placeholders, not blank white).
// The sweep gradient mirrors the real content shape so the page never
// jumps when data arrives. Purely visual; no data, no fetching.
import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn("skeleton-shimmer rounded-md", className)} {...props} />;
}

/** Stacked text lines (e.g. card title / paragraph). */
export function SkeletonText({
  lines = 2,
  className,
  lastWidth = "w-2/3",
}: {
  lines?: number;
  className?: string;
  lastWidth?: string;
}) {
  return (
    <div className={cn("space-y-2", className)} aria-hidden>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={cn("h-3", i === lines - 1 ? lastWidth : "w-full")} />
      ))}
    </div>
  );
}

export function SkeletonAvatar({ className }: { className?: string }) {
  return <Skeleton className={cn("h-10 w-10 shrink-0 rounded-full", className)} />;
}

/** Mirrors a ProductCard: square art + two title lines. */
export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div className={cn("min-w-0", className)} aria-hidden>
      <Skeleton className="aspect-square w-full rounded-xl" />
      <div className="mt-1.5 space-y-1.5 px-0.5 pb-1">
        <Skeleton className="mx-auto h-3 w-4/5" />
        <Skeleton className="mx-auto h-3 w-3/5" />
      </div>
    </div>
  );
}

/** Mirrors a data table: header bar + N rows. */
export function SkeletonTable({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-2.5 px-4 py-4", className)} aria-hidden>
      <Skeleton className="h-8 w-full rounded-lg" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-8 w-full rounded-lg opacity-80" />
      ))}
    </div>
  );
}

/** Mirrors a stat/KPI card: label, big value, delta pill. */
export function SkeletonStat({ className }: { className?: string }) {
  return (
    <div
      className={cn("rounded-2xl border border-border bg-card p-5", className)}
      aria-hidden
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-2.5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
        <Skeleton className="h-11 w-11 shrink-0 rounded-xl" />
      </div>
    </div>
  );
}

export { Skeleton };
