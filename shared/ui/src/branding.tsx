import { createContext, useContext } from "react";
import type { ReactNode } from "react";

export interface BrandConfig {
  name: string;
  logo?: string;
  darkLogo?: string;
  favicon?: string;
  colors?: Partial<
    Record<
      | "primary"
      | "primary-hover"
      | "primary-pressed"
      | "primary-soft"
      | "signal",
      string
    >
  >;
  fontFamily?: string;
}
export const defaultBrand: BrandConfig = { name: "Estiba" };
export const BrandContext = createContext<BrandConfig>(defaultBrand);
export function useBrand() {
  return useContext(BrandContext);
}
export function BrandProvider({
  brand = defaultBrand,
  children,
}: {
  brand?: BrandConfig;
  children: ReactNode;
}) {
  return (
    <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>
  );
}
export function Logo({ compact = false }: { compact?: boolean }) {
  const brand = useContext(BrandContext);
  return (
    <span className="brand">
      {brand.logo ? (
        <span>
          <img
            src={brand.logo}
            alt=""
            className={`brand-image ${brand.darkLogo ? "brand-light-image" : ""}`}
          />
          {brand.darkLogo && (
            <img
              src={brand.darkLogo}
              alt=""
              className="brand-image brand-dark-image"
            />
          )}
        </span>
      ) : (
        <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
          <rect
            x="3"
            y="3"
            width="3.5"
            height="18"
            rx="1"
            fill="var(--primary)"
          />
          <rect
            x="3"
            y="3"
            width="18"
            height="3.5"
            rx="1"
            fill="var(--primary)"
          />
          <rect
            x="3"
            y="10.25"
            width="12.5"
            height="3.5"
            rx="1"
            fill="var(--primary)"
          />
          <rect
            x="3"
            y="17.5"
            width="18"
            height="3.5"
            rx="1"
            fill="var(--primary)"
          />
          <rect
            x="16.5"
            y="13.25"
            width="4.5"
            height="3.75"
            rx=".75"
            fill="var(--signal)"
          />
        </svg>
      )}
      {!compact && <span>{brand.name}</span>}
    </span>
  );
}
