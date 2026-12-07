import { createContext, useContext, useMemo, type ReactNode } from "react";

export type CountryCode = "BD";

export const COUNTRIES: Record<
  CountryCode,
  { label: string; flag: string; currency: string; symbol: string }
> = {
  BD: { label: "Bangladesh", flag: "🇧🇩", currency: "BDT", symbol: "৳" },
};

type Ctx = { country: CountryCode; setCountry: (c: CountryCode) => void };
const CountryContext = createContext<Ctx | null>(null);

export function CountryProvider({ children }: { children: ReactNode }) {
  // Bangladesh-only store: one country, one currency (BDT).
  return (
    <CountryContext.Provider value={{ country: "BD", setCountry: () => {} }}>
      {children}
    </CountryContext.Provider>
  );
}

export function useCountry(): Ctx {
  return useContext(CountryContext) ?? { country: "BD", setCountry: () => {} };
}

/**
 * Money helpers. All prices are stored AND displayed in Bangladeshi Taka (৳).
 * No currency conversion happens anywhere anymore.
 */
export function useMoney() {
  return useMemo(() => {
    const meta = COUNTRIES.BD;
    const amount = (taka: number) => {
      const v = Number(taka || 0);
      return Number.isInteger(v) ? String(v) : v.toFixed(2);
    };
    return {
      country: "BD" as CountryCode,
      currency: meta.currency,
      symbol: meta.symbol,
      rate: 1,
      /** Numeric string only (no currency label). */
      amount,
      /** Stored currency === display currency, so this is a no-op. */
      toStored: (displayed: number) => Number(displayed || 0),
      /** Full label, e.g. `৳480`. */
      format: (taka: number) => `${meta.symbol}${amount(taka)}`,
    };
  }, []);
}