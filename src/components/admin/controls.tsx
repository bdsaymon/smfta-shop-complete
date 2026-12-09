// নতুন অ্যাডমিন কন্ট্রোল সিস্টেম (v3 রিবিল্ড)।
// সব অ্যাডমিন পেজে এই কম্পোনেন্টগুলোই ব্যবহার হবে — প্লেইন টেক্সট
// ইনপুট দিয়ে on/off, সিলেক্ট বা কনফার্ম নয়। Radix-এর ওপর তৈরি, তাই
// কীবোর্ড/অ্যাক্সেসিবিলিটি ঠিক থাকে। পোর্টালে রেন্ডার হওয়া অংশগুলো
// (Select/Modal/Popover) .admin-scope-এর বাইরে যায়, তাই সেখানে
// টোকেনের বদলে সরাসরি রঙ ব্যবহার করা হয়েছে।
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { Tilt } from "@/components/ui/tilt";
import { EmptyState } from "@/components/ui/state";

export type Option = { value: string; label: string; hint?: string };

/* ————————— Switch (on/off) ————————— */
export function ASwitch({
  checked,
  onChange,
  label,
  hint,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      {(label || hint) && (
        <div className="min-w-0">
          {label && <div className="text-sm font-semibold">{label}</div>}
          {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
        </div>
      )}
      <Switch
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-label={label}
        className="shrink-0 transition-transform active:scale-[0.96] data-[state=checked]:bg-[#ED1C24] dark:data-[state=checked]:bg-[#ED1C24]"
      />
    </div>
  );
}

/* ————————— Select (styled dropdown) ————————— */
export function ASelect({
  value,
  onChange,
  options,
  placeholder = "নির্বাচন করুন",
  disabled = false,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger
        className={cn(
          "h-10 w-full rounded-lg border border-border bg-background text-sm shadow-sm focus:ring-2 focus:ring-[#ED1C24]/25",
          className,
        )}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-72 rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xl dark:border-white/10 dark:bg-[#141b2e] dark:text-slate-100">
        {options.map((o) => (
          <SelectItem
            key={o.value}
            value={o.value}
            className="rounded-lg text-sm focus:bg-[#ED1C24]/10 focus:text-[#991B1B] dark:focus:bg-[#ED1C24]/15 dark:focus:text-red-200"
          >
            <span className="flex flex-col">
              <span>{o.label}</span>
              {o.hint && <span className="text-[11px] text-muted-foreground">{o.hint}</span>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/* ————————— Searchable select (long lists: users, products) ————————— */
export function ASearchSelect({
  value,
  onChange,
  options,
  placeholder = "খুঁজুন…",
  emptyText = "কিছু পাওয়া যায়নি",
  disabled = false,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "flex h-10 w-full items-center gap-2 rounded-lg border border-border bg-background px-3 text-left text-sm shadow-sm outline-none transition-colors hover:bg-muted/50 focus:ring-2 focus:ring-[#ED1C24]/25 disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
        >
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className={cn("min-w-0 flex-1 truncate", !selected && "text-muted-foreground")}>
            {selected ? selected.label : placeholder}
          </span>
          {selected && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onChange("");
                }
              }}
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Clear"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl dark:border-white/10 dark:bg-[#141b2e] dark:text-slate-100"
      >
        <Command>
          <CommandInput placeholder={placeholder} className="h-10 text-sm" />
          <CommandList className="max-h-64">
            <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
              {emptyText}
            </CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={`${o.label} ${o.hint ?? ""}`}
                  onSelect={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                  className="cursor-pointer rounded-lg text-sm aria-selected:bg-[#ED1C24]/10 aria-selected:text-[#991B1B] dark:aria-selected:bg-[#ED1C24]/15 dark:aria-selected:text-red-200"
                >
                  <Check
                    className={cn(
                      "mr-2 h-4 w-4 shrink-0",
                      value === o.value ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <span className="min-w-0">
                    <span className="block truncate">{o.label}</span>
                    {o.hint && (
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {o.hint}
                      </span>
                    )}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/* ————————— Segmented control (either/or) ————————— */
export function ASegmented<T extends string>({
  value,
  onChange,
  options,
  className = "",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: ReactNode }[];
  className?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/70 p-0.5",
        className,
      )}
      role="tablist"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all active:scale-[0.97]",
            value === o.value
              ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ————————— Modal ————————— */
export function AModal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        className={cn(
          "max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#141b2e] dark:text-slate-100",
          wide ? "sm:max-w-2xl" : "sm:max-w-lg",
        )}
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-bold tracking-tight">{title}</DialogTitle>
          {description && (
            <DialogDescription className="text-[13px] text-slate-500 dark:text-slate-400">
              {description}
            </DialogDescription>
          )}
        </DialogHeader>
        <div className="pt-1">{children}</div>
        {footer && <DialogFooter className="gap-2 pt-2">{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

/* ————————— Confirm modal ————————— */
export function AConfirm({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "নিশ্চিত করুন",
  cancelLabel = "বাতিল",
  danger = false,
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
}) {
  return (
    <AModal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <AButton variant="ghost" onClick={onClose}>
            {cancelLabel}
          </AButton>
          <AButton
            variant={danger ? "danger" : "primary"}
            onClick={onConfirm}
            disabled={busy}
          >
            {confirmLabel}
          </AButton>
        </>
      }
    >
      <div className="text-sm text-slate-600 dark:text-slate-300">{message}</div>
    </AModal>
  );
}

/* ————————— Badge / pill ————————— */
const BADGE_TONES: Record<string, string> = {
  success: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-emerald-500/25",
  warning: "bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-amber-500/25",
  danger: "bg-red-500/10 text-red-700 dark:text-red-300 ring-red-500/25",
  info: "bg-sky-500/10 text-sky-700 dark:text-sky-300 ring-sky-500/25",
  primary: "bg-[#ED1C24]/10 text-[#ED1C24] dark:text-red-300 ring-[#ED1C24]/25",
  neutral: "bg-slate-500/10 text-slate-600 dark:text-slate-300 ring-slate-500/25",
  violet: "bg-violet-500/10 text-violet-700 dark:text-violet-300 ring-violet-500/25",
};
export function ABadge({
  tone = "neutral",
  dot = false,
  children,
  className = "",
}: {
  tone?: keyof typeof BADGE_TONES;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset",
        BADGE_TONES[tone],
        className,
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/* ————————— Tabs ————————— */
export function ATabs({
  value,
  onChange,
  tabs,
  children,
}: {
  value: string;
  onChange: (v: string) => void;
  tabs: { value: string; label: string; icon?: ReactNode; count?: number }[];
  children: ReactNode;
}) {
  return (
    <Tabs value={value} onValueChange={onChange} className="w-full">
      <TabsList className="h-10 w-full justify-start gap-1 overflow-x-auto rounded-lg border border-border bg-muted/70 p-1 sm:w-auto">
        {tabs.map((t) => (
          <TabsTrigger
            key={t.value}
            value={t.value}
            className="gap-1.5 rounded-md px-3 text-xs font-semibold data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:shadow-sm dark:data-[state=active]:bg-slate-800 dark:data-[state=active]:text-white"
          >
            {t.icon}
            {t.label}
            {typeof t.count === "number" && (
              <span className="rounded-full bg-slate-500/15 px-1.5 py-px text-[10px] font-bold">
                {t.count}
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      {children}
    </Tabs>
  );
}
export function ATabPanel({ value, children }: { value: string; children: ReactNode }) {
  return (
    <TabsContent value={value} className="admin-tab-panel mt-4 focus-visible:outline-none">
      {children}
    </TabsContent>
  );
}

/* ————————— Buttons ————————— */
const BUTTON_VARIANTS: Record<string, string> = {
  primary:
    "btn-3d-red text-white",
  secondary:
    "bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200",
  outline:
    "border border-border bg-background text-foreground shadow-sm hover:bg-muted",
  ghost: "text-foreground hover:bg-muted",
  danger: "bg-[#ED1C24] text-white shadow-sm hover:bg-[#C8102E]",
  subtle: "bg-[#ED1C24]/10 text-[#ED1C24] hover:bg-[#ED1C24]/15 dark:text-red-300",
};
export function AButton({
  variant = "primary",
  size = "md",
  children,
  onClick,
  type = "button",
  disabled = false,
  className = "",
}: {
  variant?: keyof typeof BUTTON_VARIANTS;
  size?: "sm" | "md" | "lg";
  children: ReactNode;
  onClick?: () => void | Promise<void>;
  type?: "button" | "submit";
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex touch-manipulation select-none items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ED1C24]/40 disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" && "h-9 px-3 text-xs sm:h-8",
        size === "md" && "h-10 px-4",
        size === "lg" && "h-11 px-5",
        BUTTON_VARIANTS[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}

/* ————————— Inputs & fields ————————— */
export function AInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cn(
        "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm shadow-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-[#ED1C24]/60 focus:ring-2 focus:ring-[#ED1C24]/25",
        props.className,
      )}
    />
  );
}
export function ATextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={cn(
        "w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm shadow-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-[#ED1C24]/60 focus:ring-2 focus:ring-[#ED1C24]/25",
        props.className,
      )}
    />
  );
}
export function AField({
  label,
  hint,
  required = false,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label className="block text-[13px] font-semibold">
        {label}
        {required && <span className="ml-1 text-red-600">*</span>}
      </label>
      {children}
      {hint && <p className="text-[11px] leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}

/* ————————— Panel & page header ————————— */
export function APanel({
  title,
  subtitle,
  actions,
  children,
  className = "",
  padded = true,
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgb(15_23_42/0.04)]",
        className,
      )}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0 flex-1">
            {title && (
              <h3 className="truncate text-[15px] font-bold tracking-tight">{title}</h3>
            )}
            {subtitle && (
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={padded ? "p-5" : ""}>{children}</div>
    </section>
  );
}

export function APageHeader({
  crumbs,
  title,
  description,
  actions,
}: {
  crumbs?: { label: string; to?: string }[];
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start gap-3 border-b border-border pb-4">
      <div className="min-w-0 flex-1">
        {crumbs && crumbs.length > 0 && (
          <nav className="mb-1 flex flex-wrap items-center gap-1 text-[11px] font-medium text-muted-foreground">
            {crumbs.map((c, i) => (
              <span key={`${c.label}-${i}`} className="flex items-center gap-1">
                {i > 0 && <span className="text-muted-foreground/60">/</span>}
                {c.to ? (
                  <a href={c.to} className="hover:text-foreground hover:underline">
                    {c.label}
                  </a>
                ) : (
                  <span className="text-foreground/80">{c.label}</span>
                )}
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-xl font-bold tracking-tight md:text-2xl">{title}</h1>
        {description && (
          <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/* ————————— Count-up (dashboard KPIs, v8.1) ————————— */
/** Parses an ASCII-numeric display value ("৳ 1,234.50", "12,410", "26%").
 *  Bangla-digit / non-numeric values return null → rendered as-is. */
function parseCountable(value: string): {
  prefix: string;
  num: number;
  decimals: number;
  suffix: string;
} | null {
  const m = value.match(/^([^0-9]*)([0-9][0-9,]*(?:\.[0-9]+)?)(.*)$/);
  if (!m) return null;
  const decimals = m[2].includes(".") ? m[2].split(".")[1].length : 0;
  return { prefix: m[1], num: Number(m[2].replace(/,/g, "")), decimals, suffix: m[3] };
}
type Countable = NonNullable<ReturnType<typeof parseCountable>>;
function formatCountable(p: Countable, n: number): string {
  return `${p.prefix}${n.toLocaleString("en-US", {
    minimumFractionDigits: p.decimals,
    maximumFractionDigits: p.decimals,
  })}${p.suffix}`;
}

/** Animates a KPI value from 0 to its target in ~650ms (ease-out cubic).
 *  Reduced-motion users and non-numeric values get the final value at once. */
export function useCountUpValue(value: string): string {
  const parsed = useMemo(() => parseCountable(value), [value]);
  const [display, setDisplay] = useState(() => (parsed ? formatCountable(parsed, 0) : value));
  useEffect(() => {
    if (!parsed) {
      setDisplay(value);
      return;
    }
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 650;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(formatCountable(parsed, parsed.num * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setDisplay(formatCountable(parsed, 0));
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, parsed]);
  return display;
}

/* ————————— Stat card with sparkline ————————— */
export function AStat({
  label,
  value,
  delta,
  deltaTone = "neutral",
  icon,
  spark,
  sparkColor = "#ED1C24",
}: {
  label: string;
  value: string;
  delta?: string;
  deltaTone?: "up" | "down" | "neutral";
  icon?: ReactNode;
  spark?: number[];
  sparkColor?: string;
}) {
  const max = spark && spark.length ? Math.max(...spark, 1) : 1;
  const min = spark && spark.length ? Math.min(...spark, 0) : 0;
  const range = max - min || 1;
  const animatedValue = useCountUpValue(value);
  const points =
    spark && spark.length > 1
      ? spark
          .map((v, i) => `${(i / (spark.length - 1)) * 100},${34 - ((v - min) / range) * 28}`)
          .join(" ")
      : "";
  return (
    <Tilt className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)] transition-shadow hover:shadow-[0_2px_4px_rgb(15_23_42/0.06),0_16px_36px_rgb(15_23_42/0.12)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </div>
          <div className="mt-2 truncate text-[26px] font-bold leading-none tracking-tight tabular-nums md:text-3xl">
            {animatedValue}
          </div>
        </div>
        {icon && (
          <div className="icon-tile-3d grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ED1C24]/10 text-[#ED1C24] dark:bg-[#ED1C24]/15 dark:text-red-300">
            {icon}
          </div>
        )}
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        {delta ? (
          <span
            className={cn(
              "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
              deltaTone === "up" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
              deltaTone === "down" && "bg-red-500/10 text-red-700 dark:text-red-300",
              deltaTone === "neutral" && "bg-slate-500/10 text-slate-600 dark:text-slate-300",
            )}
          >
            {delta}
          </span>
        ) : (
          <span />
        )}
        {points && (
          <svg
            viewBox="0 0 100 36"
            preserveAspectRatio="none"
            className="h-9 w-24 shrink-0"
            aria-hidden
          >
            <polyline
              points={points}
              fill="none"
              stroke={sparkColor}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>
        )}
      </div>
    </Tilt>
  );
}

/* ————————— Empty state ————————— */
export function AEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return <EmptyState title={title} description={description} action={action} />;
}
