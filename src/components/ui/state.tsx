// v9 — shared empty / error states (admin + user side, same language).
// Presentational only: callers pass their own (already localised) copy
// and an optional action (button/link). No data fetching, no fake content.
import type { ReactNode } from "react";
import { AlertTriangle, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = "",
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-4 py-10 text-center",
        className,
      )}
    >
      <div className="grid h-12 w-12 place-items-center rounded-2xl border border-border bg-muted text-muted-foreground shadow-sm">
        {icon ?? <Search className="h-5 w-5" />}
      </div>
      <div className="mt-3 text-sm font-bold">{title}</div>
      {description && (
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  icon,
  title,
  description,
  action,
  className = "",
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-4 py-10 text-center",
        className,
      )}
    >
      <div className="grid h-12 w-12 place-items-center rounded-2xl border border-destructive/20 bg-destructive/10 text-destructive shadow-sm">
        {icon ?? <AlertTriangle className="h-5 w-5" />}
      </div>
      <div className="mt-3 text-sm font-bold">{title}</div>
      {description && (
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
