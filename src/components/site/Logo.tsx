import { Link } from "@tanstack/react-router";
import { JineShopMark } from "./product-art";

export function Logo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const text =
    size === "lg" ? "text-xl sm:text-2xl" : size === "sm" ? "text-base" : "text-lg sm:text-xl";
  const iconSize =
    size === "lg" ? "h-8 w-8 sm:h-9 sm:w-9" : size === "sm" ? "h-6 w-6" : "h-7 w-7 sm:h-8 sm:w-8";
  return (
    <Link
      to="/"
      dir="ltr"
      className={`font-black tracking-tight ${text} flex shrink-0 items-center gap-2 whitespace-nowrap text-[#1E1B4B]`}
    >
      <JineShopMark className={`${iconSize} shrink-0`} />
      <span className="leading-none">
        <span className="text-[#4F46E5]">SMFTA</span>{" "}
        <span className="text-[#1E1B4B]">SHOP</span>
      </span>
    </Link>
  );
}
