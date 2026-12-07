import { Link } from "@tanstack/react-router";
import { useSiteBranding } from "@/hooks/use-site-branding";

export function Logo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const text =
    size === "lg" ? "text-2xl sm:text-3xl" : size === "sm" ? "text-lg" : "text-xl sm:text-2xl";
  const { site_name } = useSiteBranding();
  const name = (site_name || "MSFTA SHOP").trim();
  const [first, ...rest] = name.split(/\s+/);
  const second = rest.join(" ");
  return (
    <Link
      to="/"
      dir="ltr"
      className={`font-extrabold tracking-tight ${text} flex shrink-0 items-center gap-1 whitespace-nowrap`}
    >
      <span className="text-brand">{first}</span>
      {second && <span className="text-foreground">{second}</span>}
      <span className="ms-0.5 inline-block h-2 w-2 shrink-0 rounded-full bg-primary" />
    </Link>
  );
}
