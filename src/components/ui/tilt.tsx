// v9 — pointer 3D tilt wrapper (admin KPI cards etc.).
// Subtle (max ~6deg), transform-only, rAF-free: writes CSS vars straight
// to the element so it never re-renders on mousemove. Disabled on touch
// devices and for prefers-reduced-motion users.
import { useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Tilt({
  children,
  className = "",
  max = 6,
  scale = 1.015,
  disabled = false,
}: {
  children: ReactNode;
  className?: string;
  /** Max tilt in degrees. */
  max?: number;
  /** Scale while tilted. */
  scale?: number;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);

  const tiltAllowed = () => {
    if (disabled || typeof window === "undefined") return false;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    if (window.matchMedia("(pointer: coarse)").matches) return false;
    return true;
  };

  const onMove = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || !tiltAllowed()) return;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-py * max).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(px * max).toFixed(2)}deg`);
    el.style.setProperty("--ts", String(scale));
  };

  const onLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.removeProperty("--rx");
    el.style.removeProperty("--ry");
    el.style.removeProperty("--ts");
  };

  return (
    <div
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className={cn("tilt-3d", className)}
    >
      {children}
    </div>
  );
}
