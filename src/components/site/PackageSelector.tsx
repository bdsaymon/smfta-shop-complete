import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";

export type SelectablePackage = {
  label: string;
  price: number;
  [key: string]: unknown;
};

export function isPackageOutOfStock(pkg: Record<string, unknown>): boolean {
  const truthy = (v: unknown) => v === true || v === "true" || v === 1 || v === "1";
  if (truthy(pkg?.stock_out) || truthy(pkg?.stockOut) || truthy(pkg?.out_of_stock)) return true;
  if (pkg?.in_stock === false || pkg?.inStock === false || pkg?.available === false) return true;
  if (typeof pkg?.stock === "number" && pkg.stock <= 0) return true;
  const status = String(pkg?.status ?? "").toLowerCase();
  if (status === "stock_out" || status === "out_of_stock" || status === "unavailable") return true;
  return false;
}

export function SectionHeader({
  n,
  title,
  right,
}: {
  n: number;
  title: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2 sm:mb-4">
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1E1B4B] text-xs font-black text-white shadow-2xs sm:h-7 sm:w-7 sm:text-sm">
          {n}
        </span>
        <h2 className="truncate text-sm font-black text-[#1E1B4B] sm:text-base">{title}</h2>
      </div>
      {right}
    </div>
  );
}

/**
 * JineShop package grid: 2 columns on mobile, 3 columns on desktop.
 * Centered bold navy label on top, centered "BDT <price>" below, and
 * top-left navy checkmark badge when selected.
 */
export function PackageSelector({
  packages,
  selectedIndex,
  onSelect,
  formatPrice,
  emptyLabel,
}: {
  packages: SelectablePackage[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  formatPrice: (price: number) => string;
  currency?: string;
  seedKey?: string;
  emptyLabel?: string;
}) {
  const { t } = useTranslation();
  const visible = packages.filter(
    (p) => String(p?.label ?? "").trim() || Number(p?.price) > 0,
  ).length;

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5">
      {visible === 0 && (
        <div className="col-span-2 rounded-xl border border-dashed border-border/70 bg-muted/30 p-4 text-center text-xs text-muted-foreground sm:col-span-3">
          {emptyLabel ??
            t("topup.noOffers", {
              defaultValue: "No offers available for this product yet. Please check back soon.",
            })}
        </div>
      )}
      {packages.map((pkg, i) => {
        if (!String(pkg?.label ?? "").trim() && !(Number(pkg?.price) > 0)) return null;
        const outOfStock = isPackageOutOfStock(pkg);
        const active = i === selectedIndex && !outOfStock;
        const displayLabel = String(pkg.label ?? "").trim();
        return (
          <button
            key={`${displayLabel}-${i}`}
            type="button"
            onClick={() => !outOfStock && onSelect(i)}
            disabled={outOfStock}
            aria-disabled={outOfStock}
            className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg border px-2 py-2.5 text-center transition-all duration-150 sm:min-h-[60px] sm:px-3 ${
              outOfStock
                ? "cursor-not-allowed border-destructive/40 bg-destructive/[0.04]"
                : active
                  ? "border-[#1E1B4B] bg-[#EEF2FF]/70 ring-1 ring-[#1E1B4B] active:scale-[0.98]"
                  : "border-[#E5E7EB] bg-white hover:border-[#4F46E5]/60 hover:bg-slate-50/70 active:scale-[0.98]"
            }`}
          >
            {active && (
              <span
                aria-hidden
                className="absolute start-0 top-0 flex h-4 w-4 items-center justify-center rounded-ee-md bg-[#1E1B4B] text-white"
              >
                <Check className="h-2.5 w-2.5 stroke-[3]" />
              </span>
            )}
            <span className="line-clamp-2 text-[12px] font-extrabold leading-tight text-[#1E1B4B] sm:text-sm">
              {displayLabel}
            </span>
            <span
              className={`text-[11px] font-bold sm:text-xs ${
                outOfStock ? "text-destructive" : "text-[#4F46E5]"
              }`}
            >
              BDT {formatPrice(Number(pkg.price) || 0)}
            </span>
            {outOfStock && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/75">
                <span className="rounded bg-destructive px-2 py-0.5 text-[10px] font-black uppercase text-white">
                  Stock Out
                </span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
