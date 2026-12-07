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
    <div className="mb-4 flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#ED1C24] text-base font-bold text-white shadow-md">
          {n}
        </span>
        <h2 className="truncate text-lg font-bold">{title}</h2>
      </div>
      {right}
    </div>
  );
}

/**
 * v7.1 — pack options: label gets the full button width on its own row
 * (radio + full label, price below) so long labels like "25 Diamond" or
 * "Weekly+Monthly" never truncate to "25 Diamo…" / "Monthl y" in the
 * narrow 2-column mobile grid. Selected = red border + light-red bg.
 */
export function PackageSelector({
  packages,
  selectedIndex,
  onSelect,
  formatPrice,
  currency,
  seedKey = "",
  emptyLabel,
}: {
  packages: SelectablePackage[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  formatPrice: (price: number) => string;
  currency: string;
  seedKey?: string;
  emptyLabel?: string;
}) {
  const { t } = useTranslation();
  const visible = packages.filter(
    (p) => String(p?.label ?? "").trim() || Number(p?.price) > 0,
  ).length;
  // The shop prices in BDT — show the reference-style "TK" suffix.
  const priceSuffix = currency === "৳" ? "TK" : currency;
  // Packs with a diamond / membership flavour get the small blue diamond glyph.
  const hasDiamondGlyph = (label: string) =>
    /diamond|weekly|monthly|membership|pass/i.test(label);

  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
      {visible === 0 && (
        <div className="col-span-2 rounded-xl border border-dashed border-border/70 bg-muted/30 p-4 text-center text-xs text-muted-foreground">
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
            className={`relative flex min-h-[44px] flex-col items-stretch gap-1 overflow-hidden rounded-xl border px-2.5 py-2.5 text-start transition-all duration-200 sm:px-3 ${
              outOfStock
                ? "cursor-not-allowed border-destructive/40 bg-destructive/[0.04]"
                : active
                  ? "border-[#ED1C24] bg-[#FEF2F2] shadow-sm active:scale-[0.98]"
                  : "border-[#E5E7EB] bg-white hover:border-[#ED1C24]/40 hover:bg-[#FEF2F2]/50 active:scale-[0.98]"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition ${
                  active ? "border-[#ED1C24]" : "border-[#D1D5DB] bg-white"
                }`}
              >
                {active && <span className="h-2.5 w-2.5 rounded-full bg-[#ED1C24]" />}
              </span>
              <span className="min-w-0 flex-1 break-words text-[12px] font-semibold leading-snug text-foreground sm:text-sm">
                {displayLabel}
                {hasDiamondGlyph(displayLabel) && (
                  <span aria-hidden className="ms-1 text-[11px] leading-none text-[#2563EB]">
                    ◆
                  </span>
                )}
              </span>
            </span>
            <span
              className={`ps-7 text-[12px] font-black sm:text-sm ${outOfStock ? "text-destructive" : "text-[#ED1C24]"}`}
            >
              {formatPrice(Number(pkg.price) || 0)} {priceSuffix}
            </span>
            {outOfStock && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <span
                  aria-hidden
                  className="absolute start-[-10%] top-1/2 h-[2px] w-[120%] -rotate-6 bg-destructive/60"
                />
                <span className="rounded-lg bg-destructive/25 px-3 py-1 text-xs font-black uppercase tracking-[0.14em] text-destructive/70">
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
