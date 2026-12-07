import { useEffect, useState } from "react";

/** Refined "assistant is working" state: orbiting ring, shimmer label, soft dots. */
export function ThinkingIndicator({
  label = "Thinking…",
  steps,
}: {
  label?: string;
  /** Optional rotating status phrases shown instead of the static label. */
  steps?: string[];
}) {
  const [i, setI] = useState(0);
  const rotating = steps && steps.length > 1;

  useEffect(() => {
    if (!rotating) return;
    setI(0);
    const id = setInterval(() => setI((v) => (v + 1) % steps!.length), 2200);
    return () => clearInterval(id);
  }, [rotating, steps?.join("|")]);

  const shown = rotating ? steps![i] : (steps?.[0] ?? label);

  return (
    <div className="inline-flex items-center gap-3 rounded-full border border-border/50 bg-card/60 py-1.5 pe-4 ps-2 shadow-[0_6px_20px_-12px_hsl(var(--primary)/0.55)] backdrop-blur-md">
      <span className="relative grid h-7 w-7 shrink-0 place-items-center">
        <span className="absolute inset-0 rounded-full bg-primary/10" />
        <span className="absolute inset-0 animate-spin rounded-full border-[1.5px] border-primary/25 border-t-primary [animation-duration:1.1s]" />
        <span className="relative h-1.5 w-1.5 rounded-full bg-primary [animation:chat-pulse_1.4s_ease-in-out_infinite]" />
      </span>
      <span className="flex items-baseline gap-2">
        <span
          key={shown}
          className="bg-gradient-to-r from-muted-foreground/60 via-foreground to-muted-foreground/60 bg-[length:200%_100%] bg-clip-text text-[12.5px] font-semibold tracking-[0.01em] text-transparent [animation:chat-shimmer_2.2s_linear_infinite]"
        >
          {shown}
        </span>
        <span className="flex items-center gap-1">
          {[0, 180, 360].map((d) => (
            <span
              key={d}
              className="h-1 w-1 rounded-full bg-primary/60 [animation:chat-dot_1.4s_ease-in-out_infinite]"
              style={{ animationDelay: `${d}ms` }}
            />
          ))}
        </span>
      </span>
    </div>
  );
}
