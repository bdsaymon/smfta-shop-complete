import { useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  MoreHorizontal,
  Search,
  Plus,
  Filter,
  Download,
  Pencil,
  Trash2,
  Eye,
  Copy,
  X,
  CheckSquare,
  Square,
  Trash,
  ArrowRight,
  FileSpreadsheet,
  FileJson,
  Inbox,
} from "lucide-react";
import { useLang } from "@/lib/lang";
import { toast } from "sonner";
import { ASelect, ASegmented, useCountUpValue } from "@/components/admin/controls";
import { Tilt } from "@/components/ui/tilt";
import { SkeletonTable } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";

/* ————————— Page shell ————————— */
export function PageHeader({
  bn,
  en,
  description,
  descriptionEn,
  actions,
}: {
  bn: string;
  en: string;
  description?: string;
  descriptionEn?: string;
  actions?: ReactNode;
}) {
  const { lang } = useLang();
  const primary = lang === "bn" ? bn : en;
  const secondary = lang === "bn" ? en : bn;
  const desc = lang === "bn" ? description : (descriptionEn ?? description);
  return (
    <header className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:flex-wrap sm:items-start">
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#ED1C24] dark:text-red-400">
          {secondary}
        </div>
        <h1 className="mt-1 text-xl font-bold tracking-tight md:text-2xl">{primary}</h1>
        <div aria-hidden className="mt-2 h-[3px] w-7 rounded-full bg-gradient-to-r from-[#ED1C24] to-[#C8102E]" />
        {desc && <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">{desc}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/* ————————— Section header (groups features inside a page) ————————— */
export function SectionHeader({
  bn,
  en,
  description,
  actions,
}: {
  bn: string;
  en: string;
  description?: string;
  actions?: ReactNode;
}) {
  const { lang } = useLang();
  const primary = lang === "bn" ? bn : en;
  const secondary = lang === "bn" ? en : bn;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {secondary}
        </div>
        <h2 className="mt-0.5 text-base font-bold tracking-tight">{primary}</h2>
        <div aria-hidden className="mt-1.5 h-[3px] w-6 rounded-full bg-gradient-to-r from-[#ED1C24] to-[#C8102E]" />
        {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function GlassCard({
  bn,
  en,
  actions,
  children,
  className = "",
}: {
  bn?: string;
  en?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const { lang } = useLang();
  const primary = lang === "bn" ? bn : en;
  const secondary = lang === "bn" ? en : bn;
  return (
    <div className={`rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgb(15_23_42/0.04),0_10px_28px_rgb(15_23_42/0.08)] ${className}`}>
      {(bn || en || actions) && (
        <div className="mb-4 flex flex-col gap-3 border-b border-border px-5 pb-4 pt-4 sm:flex-row sm:items-center">
          <div className="min-w-0">
            {secondary && (
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {secondary}
              </div>
            )}
            {primary && (
              <h3 className="mt-0.5 text-[15px] font-bold tracking-tight sm:truncate">
                {primary}
              </h3>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{actions}</div>}
        </div>
      )}
      <div className={bn || en || actions ? "px-5 pb-5" : "p-5"}>{children}</div>
    </div>
  );
}

/* ————————— Buttons / pills ————————— */
export function InkButton({
  children,
  onClick,
  className = "",
  type = "button",
  disabled = false,
  variant = "default",
  "data-testid": testId,
  "aria-label": ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void | Promise<void>;
  className?: string;
  type?: "button" | "submit";
  disabled?: boolean;
  variant?: "default" | "ghost";
  "data-testid"?: string;
  "aria-label"?: string;
}) {
  const baseCls = "inline-flex touch-manipulation select-none items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ED1C24]/40 disabled:cursor-not-allowed disabled:opacity-50";
  const variantCls = variant === "ghost"
    ? "border border-border bg-background text-foreground shadow-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    : "btn-3d-red text-white";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      aria-label={ariaLabel}
      className={`${baseCls} ${variantCls} ${className}`}
    >
      {children}
    </button>
  );
}
export function GhostButton({
  children,
  onClick,
  className = "",
  disabled = false,
  "data-testid": testId,
  "aria-label": ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
  "data-testid"?: string;
  "aria-label"?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      aria-label={ariaLabel}
      className={`inline-flex min-h-9 touch-manipulation select-none items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

/* ————————— Crud dialog ————————— */
export type CrudField = {
  key: string;
  label: string;
  bn?: string;
  type?: "text" | "textarea" | "number" | "select" | "switch" | "segmented";
  options?: (string | { value: string; label: string })[];
  /** Dynamic options based on the current form values (e.g. products filtered by category). */
  optionsFor?: (values: Record<string, string>) => (string | { value: string; label: string })[];
  /** Key of another field this one depends on — value resets when that field changes. */
  dependsOn?: string;
  hint?: string;
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
};

function normalizeOptions(opts?: (string | { value: string; label: string })[]) {
  return (opts ?? []).map((o) =>
    typeof o === "string"
      ? o.includes("::")
        ? { value: o.split("::")[0], label: o.split("::").slice(1).join("::") }
        : { value: o, label: o }
      : o,
  );
}

/**
 * Renders overlays on <body> so backdrop-blur/overflow-hidden ancestors in the
 * admin shell can't clip or hide them, and locks page scroll while open.
 */
function Overlay({ children, z = 9990 }: { children: ReactNode; z?: number }) {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="admin-scope admin-modal-backdrop fixed inset-0 flex items-end justify-center bg-slate-900/50 p-3 backdrop-blur-sm md:items-center"
      style={{ zIndex: z }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** Turns any row value into a clean string for form inputs (never "[object Object]"). */
export function toFieldValue(v: unknown): string {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : "")).join("\n");
  if (typeof v === "object") return "";
  return String(v);
}

export function CrudDialog({
  title,
  fields,
  initial,
  onClose,
  onSubmit,
  draftKey,
}: {
  title: string;
  fields: CrudField[];
  initial?: Record<string, string>;
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => void;
  draftKey?: string;
}) {
  const { lang, t, pick } = useLang();
  const storageKey = `admin-draft:${draftKey ?? title}:${fields.map((f) => f.key).join(",")}`;
  const [values, setValues] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    fields.forEach((f) => {
      v[f.key] = initial?.[f.key] ?? f.defaultValue ?? "";
    });
    // Restore an auto-saved draft so a reload / tab switch never loses typing.
    try {
      if (typeof window !== "undefined") {
        const raw = window.localStorage.getItem(storageKey);
        if (raw) {
          const saved = JSON.parse(raw) as Record<string, string>;
          fields.forEach((f) => {
            if (typeof saved?.[f.key] === "string" && saved[f.key] !== "") v[f.key] = saved[f.key];
          });
        }
      }
    } catch {}
    return v;
  });
  const [restored, setRestored] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const isEditing = Boolean(initial && Object.keys(initial).length > 0);
  const baseline = useRef<string>("");
  if (!baseline.current) {
    const b: Record<string, string> = {};
    fields.forEach((f) => {
      b[f.key] = initial?.[f.key] ?? f.defaultValue ?? "";
    });
    baseline.current = JSON.stringify(b);
  }
  const dirty = JSON.stringify(values) !== baseline.current;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = window.localStorage.getItem(storageKey);
    if (raw) setRestored(true);
  }, [storageKey]);

  // Auto-save draft (debounced) while the admin types.
  useEffect(() => {
    if (typeof window === "undefined" || !dirty) return;
    const id = window.setTimeout(() => {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(values));
      } catch {}
    }, 400);
    return () => window.clearTimeout(id);
  }, [values, dirty, storageKey]);

  // Warn before leaving/reloading with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const clearDraft = () => {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {}
  };

  const forceClose = () => {
    setConfirmDiscard(false);
    clearDraft();
    onClose();
  };

  const requestClose = () => {
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    forceClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearDraft();
    onSubmit(values);
  };

  const setField = (key: string, val: string) => {
    setConfirmDiscard(false);
    setValues((v) => {
      const next = { ...v, [key]: val };
      fields.forEach((f) => {
        if (f.dependsOn === key) next[f.key] = "";
      });
      return next;
    });
  };

  const twoCol = fields.length > 5;

  return (
    <Overlay z={9990}>
      <div
        role="dialog"
        aria-modal="true"
        className="admin-modal-pop relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-white p-0 text-slate-900 shadow-2xl dark:bg-[#141b2e] dark:text-slate-100"
      >
        <button
          type="button"
          onClick={requestClose}
          className="absolute right-3 top-3 z-10 grid h-9 w-9 touch-manipulation place-items-center rounded-full border border-border bg-background text-muted-foreground shadow-sm hover:bg-muted hover:text-foreground"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
        <div className="shrink-0 border-b border-border px-5 pb-3 pt-5 md:px-6">
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {isEditing ? t("সম্পাদনা", "Edit") : t("নতুন", "New")}
          </div>
          <h2 className="text-lg font-bold tracking-tight">{pick(title)}</h2>
          {restored && (
            <div className="mt-1 text-[11px] font-medium text-emerald-600">
              {t("সংরক্ষিত ড্রাফট ফিরিয়ে আনা হয়েছে", "Unsaved draft restored")}
            </div>
          )}
        </div>
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 md:px-6 ${
              twoCol ? "grid gap-3 sm:grid-cols-2" : "space-y-3"
            }`}
          >
            {fields.map((f) => {
            const labelText = f.bn ? (lang === "bn" ? f.bn : f.label) : f.label;
            return (
              <div
                key={f.key}
                className={`space-y-1.5 ${twoCol && f.type === "textarea" ? "sm:col-span-2" : ""}`}
              >
                <label className="text-xs font-semibold">
                  {labelText}
                  {f.required && <span className="ml-1 text-red-600">*</span>}
                </label>
                {f.type === "textarea" ? (
                  <TextArea
                    rows={3}
                    required={f.required}
                    placeholder={f.placeholder}
                    value={values[f.key]}
                    onChange={(e) => setField(f.key, e.target.value)}
                  />
                ) : f.type === "switch" ? (
                  <div className="flex h-10 items-center rounded-lg border border-border bg-muted/40 px-3">
                    <Toggle
                      checked={values[f.key] === "true" || values[f.key] === "1"}
                      onChange={(v) => setField(f.key, v ? "true" : "false")}
                    />
                    <span className="ml-3 text-sm font-medium">
                      {values[f.key] === "true" || values[f.key] === "1"
                        ? t("চালু", "On")
                        : t("বন্ধ", "Off")}
                    </span>
                  </div>
                ) : f.type === "segmented" ? (
                  <ASegmented
                    value={values[f.key]}
                    onChange={(v) => setField(f.key, v)}
                    options={normalizeOptions(f.optionsFor ? f.optionsFor(values) : f.options).map(
                      (o) => ({ value: o.value, label: o.label }),
                    )}
                  />
                ) : f.type === "select" ? (
                  <ASelect
                    value={values[f.key]}
                    onChange={(v) => setField(f.key, v)}
                    options={normalizeOptions(f.optionsFor ? f.optionsFor(values) : f.options)}
                    placeholder={t("নির্বাচন করুন", "Select")}
                  />
                ) : (
                  <TextInput
                    type={f.type ?? "text"}
                    required={f.required}
                    placeholder={f.placeholder}
                    value={values[f.key]}
                    onChange={(e) => setField(f.key, e.target.value)}
                  />
                )}
                {f.hint && <div className="text-[11px] text-muted-foreground">{f.hint}</div>}
              </div>
            );
            })}
          </div>
          <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/40 px-5 py-3 md:px-6">
            {confirmDiscard ? (
              <>
                <span className="me-auto text-xs font-semibold text-amber-700 dark:text-amber-300">
                  {t("অসংরক্ষিত পরিবর্তন বাতিল করবেন?", "Discard unsaved changes?")}
                </span>
                <GhostButton onClick={() => setConfirmDiscard(false)}>
                  {t("ফিরে যান", "Keep editing")}
                </GhostButton>
                <button
                  type="button"
                  onClick={forceClose}
                  className="inline-flex min-h-9 touch-manipulation items-center gap-1.5 rounded-lg bg-[#ED1C24] px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#C8102E]"
                >
                  {t("হ্যাঁ, বাতিল করুন", "Discard")}
                </button>
              </>
            ) : (
              <>
                {dirty && (
                  <span className="me-auto text-[11px] text-muted-foreground">
                    {t("ড্রাফট সেভ হচ্ছে…", "Draft auto-saved")}
                  </span>
                )}
                <GhostButton onClick={requestClose}>{t("বাতিল", "Cancel")}</GhostButton>
                <InkButton type="submit">
                  <Plus className="h-3.5 w-3.5" /> {t("সেভ করুন", "Save")}
                </InkButton>
              </>
            )}
          </div>
        </form>
      </div>
    </Overlay>
  );
}

/* ————————— useCrudRows hook ————————— */
export function useCrudRows<T>(
  initial: T[],
  build: (v: Record<string, string>, index: number) => T,
) {
  const [rows, setRows] = useState<T[]>(initial);
  const add = (v: Record<string, string>) => setRows((prev) => [build(v, prev.length), ...prev]);
  const remove = (predicate: (row: T) => boolean) =>
    setRows((prev) => prev.filter((r) => !predicate(r)));
  const update = (predicate: (row: T) => boolean, patch: Partial<T>) =>
    setRows((prev) => prev.map((r) => (predicate(r) ? { ...r, ...patch } : r)));
  const duplicate = (predicate: (row: T) => boolean) =>
    setRows((prev) => {
      const idx = prev.findIndex(predicate);
      if (idx < 0) return prev;
      return [...prev.slice(0, idx + 1), { ...prev[idx] }, ...prev.slice(idx + 1)];
    });
  return { rows, add, remove, update, duplicate, setRows };
}

/* ————————— Toolbar ————————— */
export function Toolbar({
  onAdd,
  addLabel = "নতুন / Add",
  extra,
  fields,
  onCreate,
  dialogTitle,
  onExport,
  onFilterChange,
}: {
  onAdd?: () => void;
  addLabel?: string;
  extra?: ReactNode;
  fields?: CrudField[];
  onCreate?: (values: Record<string, string>) => void;
  dialogTitle?: string;
  onExport?: () => void;
  onFilterChange?: (q: string) => void;
}) {
  const { t, pick } = useLang();
  const [open, setOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const handleAdd = fields && fields.length > 0 ? () => setOpen(true) : onAdd;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 shadow-sm">
        <Search className="h-4 w-4 text-muted-foreground" />
        <input
          ref={searchRef}
          placeholder={t("খুঁজুন…", "Search…")}
          onChange={(e) => onFilterChange?.(e.target.value)}
          className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      <GhostButton onClick={() => searchRef.current?.focus()}>
        <Filter className="h-3.5 w-3.5" /> {t("ফিল্টার", "Filter")}
      </GhostButton>
      <GhostButton onClick={onExport}>
        <Download className="h-3.5 w-3.5" /> {t("এক্সপোর্ট", "Export")}
      </GhostButton>
      {extra}
      {handleAdd && (
        <InkButton onClick={handleAdd}>
          <Plus className="h-3.5 w-3.5" /> {pick(addLabel)}
        </InkButton>
      )}
      {open && fields && (
        <CrudDialog
          title={dialogTitle ?? addLabel}
          fields={fields}
          onClose={() => setOpen(false)}
          onSubmit={(v) => {
            onCreate?.(v);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

/* ————————— Three-dot menu ————————— */
export type MenuAction = {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
};

export function ThreeDotMenu({ actions }: { actions?: MenuAction[] }) {
  const { pick } = useLang();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const openedAtRef = useRef<number>(0);
  const lastWidthRef = useRef<number>(typeof window !== "undefined" ? window.innerWidth : 1024);
  const [open, setOpen] = useState(false);
  const [isCompact, setIsCompact] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const items: MenuAction[] = (actions ?? []).map((a) => ({ ...a, label: pick(a.label) }));
  const runAction = (a: MenuAction) => {
    if (a.onClick) a.onClick();
    else toast.info(`${a.label}: not available for this record`);
  };

  useEffect(() => {
    const syncViewport = () => setIsCompact(window.innerWidth < 640);
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  const updatePosition = () => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const menuWidth = 196;
    const menuHeight = Math.max(48, items.length * 40 + 14);
    const margin = 10;
    const left = Math.min(
      Math.max(margin, rect.right - menuWidth),
      window.innerWidth - menuWidth - margin,
    );
    const roomBelow = window.innerHeight - rect.bottom;
    const top =
      roomBelow >= menuHeight + margin
        ? rect.bottom + 8
        : Math.max(margin, rect.top - menuHeight - 8);
    setPos({ top, left });
  };

  const toggle = () => {
    setOpen((v) => {
      if (!v) {
        openedAtRef.current = Date.now();
        lastWidthRef.current = window.innerWidth;
        updatePosition();
      }
      return !v;
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onResize = () => {
      // Only close on horizontal viewport change (rotation / desktop resize).
      // Mobile browser address-bar height changes fire resize without width change.
      if (window.innerWidth !== lastWidthRef.current) {
        lastWidthRef.current = window.innerWidth;
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, items.length]);

  if (items.length === 0) return null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const savedY = window.scrollY;
          toggle();
          requestAnimationFrame(() => {
            if (Math.abs(window.scrollY - savedY) > 4) {
              window.scrollTo({ top: savedY, behavior: "instant" as ScrollBehavior });
            }
          });
        }}
        className="grid h-10 w-10 touch-manipulation select-none place-items-center rounded-full border border-border bg-background text-muted-foreground shadow-sm outline-none hover:bg-muted hover:text-foreground sm:h-8 sm:w-8"
        aria-label="Actions"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open &&
        createPortal(
          <>
            <button
              type="button"
              className="fixed inset-0 z-[9998] cursor-default touch-manipulation bg-slate-900/20 backdrop-blur-[1px] sm:bg-transparent sm:backdrop-blur-0"
              aria-label="Close actions menu"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                // Ignore accidental instant tap-through on the exact frame the menu opens
                if (Date.now() - openedAtRef.current < 120) return;
                const savedY = window.scrollY;
                setOpen(false);
                requestAnimationFrame(() => {
                  if (Math.abs(window.scrollY - savedY) > 4) {
                    window.scrollTo({ top: savedY, behavior: "instant" as ScrollBehavior });
                  }
                });
              }}
            />
            <div
              role="menu"
              className={
                isCompact
                  ? "admin-modal-backdrop fixed inset-x-3 bottom-3 z-[9999] max-h-[70vh] overflow-y-auto rounded-2xl border border-border bg-card p-2 shadow-2xl"
                  : "admin-modal-backdrop fixed z-[9999] w-48 rounded-xl border border-border bg-card p-1.5 shadow-2xl"
              }
              style={isCompact ? undefined : { top: pos.top, left: pos.left }}
            >
              {isCompact && (
                <div className="mb-1 border-b border-border px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {pick("অ্যাকশন / Actions")}
                </div>
              )}

              {items.map((a, i) => (
                <button
                  key={`${a.label}-${i}`}
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const savedY = window.scrollY;
                    setOpen(false);
                    runAction(a);
                    requestAnimationFrame(() => {
                      if (Math.abs(window.scrollY - savedY) > 4) {
                        window.scrollTo({ top: savedY, behavior: "instant" as ScrollBehavior });
                      }
                    });
                  }}
                  className={`flex w-full touch-manipulation select-none items-center gap-2 rounded-lg px-3 py-3 text-left text-sm font-semibold hover:bg-muted active:bg-muted sm:rounded-lg sm:py-2 sm:text-xs sm:font-medium ${
                    a.danger ? "text-red-700 dark:text-red-400" : "text-foreground"
                  }`}
                >
                  {a.icon}
                  <span className="whitespace-nowrap">{a.label}</span>
                </button>
              ))}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

/* ————————— View dialog (row details) ————————— */
function ViewDialog({
  title,
  row,
  onClose,
}: {
  title: string;
  row: Record<string, unknown>;
  onClose: () => void;
}) {
  const { t, pick } = useLang();
  const HIDDEN = new Set([
    "id",
    "user_id",
    "category_id",
    "product_id",
    "shard_id",
    "reference_id",
    "order_id",
    "assigned_to",
  ]);
  const prettyKey = (k: string) => k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const prettyValue = (v: unknown): string => {
    if (v == null || v === "") return "—";
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (Array.isArray(v))
      return (
        v
          .map((x) =>
            x && typeof x === "object"
              ? [
                  (x as Record<string, unknown>).label,
                  (x as Record<string, unknown>).price != null
                    ? `— ${(x as Record<string, unknown>).price}`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" ")
              : String(x),
          )
          .filter((s) => s.trim())
          .join(" · ") || "—"
      );
    if (typeof v === "object") {
      const o = v as Record<string, unknown>;
      return String(o.name ?? o.label ?? o.title ?? "—");
    }
    return String(v);
  };
  const entries = Object.entries(row).filter(([k]) => !HIDDEN.has(k) && !k.startsWith("_"));
  return (
    <Overlay z={9991}>
      <div className="admin-modal-pop glass-panel relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden p-5 md:p-6">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 z-10 grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted text-muted-foreground hover:text-foreground"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
        <div className="mb-4 shrink-0">
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {t("বিস্তারিত", "Details")}
          </div>
          <h2 className="text-lg font-bold tracking-tight">{pick(title)}</h2>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain">
          {entries.map(([k, v]) => (
            <div
              key={k}
              className="grid grid-cols-[110px_1fr] gap-3 border-t border-white/60 py-2 first:border-t-0 first:pt-0 dark:border-white/10"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {prettyKey(k)}
              </div>
              <div className="break-words text-sm">{prettyValue(v)}</div>
            </div>
          ))}
        </div>
        <div className="mt-5 shrink-0 flex justify-end border-t border-white/60 pt-4 dark:border-white/10">
          <InkButton onClick={onClose}>{t("বন্ধ", "Close")}</InkButton>
        </div>
      </div>
    </Overlay>
  );
}

/* ————————— Confirm dialog ————————— */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  tone = "default",
}: {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  tone?: "default" | "danger";
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const danger = tone === "danger";
  return (
    <Overlay z={9992}>
      <div className="admin-modal-pop glass-panel relative max-h-[92vh] w-full max-w-md overflow-y-auto p-5 md:p-6">
        <button
          type="button"
          onClick={onCancel}
          className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted text-muted-foreground hover:text-foreground dark:bg-white/10"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
        <div className="mb-3 flex items-start gap-3">
          {danger && (
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">
              <Trash2 className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0">
            <h2 className="text-base font-bold tracking-tight">{title}</h2>
          </div>
        </div>
        <div className="text-sm text-muted-foreground">{message}</div>
        <div className="mt-5 flex items-center justify-end gap-2 border-t border-white/60 pt-4 dark:border-white/10">
          <GhostButton onClick={onCancel}>{cancelLabel}</GhostButton>
          <button
            type="button"
            onClick={onConfirm}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors ${danger ? "bg-[#ED1C24] hover:bg-[#C8102E]" : "bg-[#ED1C24] hover:bg-[#C8102E]"}`}
          >
            {danger && <Trash2 className="h-3.5 w-3.5" />} {confirmLabel}
          </button>
        </div>
      </div>
    </Overlay>
  );
}

/* ————————— Data table ————————— */
export type RowCrud<T> = {
  remove?: (predicate: (row: T) => boolean) => void;
  duplicate?: (predicate: (row: T) => boolean) => void;
  update?: (predicate: (row: T) => boolean, patch: Partial<T>) => void;
  editFields?: CrudField[];
};

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  menuFor,
  onDelete,
  onDuplicate,
  onEdit,
  editFields,
  editTitle = "সম্পাদনা / Edit",
  crud,
  selectable = false,
  loading = false,
}: {
  columns: {
    key: keyof T | string;
    label: string;
    render?: (row: T) => ReactNode;
    hideOnMobile?: boolean;
  }[];
  rows: T[];
  rowKey: (row: T) => string;
  menuFor?: (row: T) => MenuAction[] | undefined;
  onDelete?: (row: T) => void;
  onDuplicate?: (row: T) => void;
  onEdit?: (row: T, values: Record<string, string>) => void;
  editFields?: CrudField[];
  editTitle?: string;
  crud?: RowCrud<T>;
  selectable?: boolean;
  loading?: boolean;
}) {
  const { t, pick } = useLang();
  const [viewRow, setViewRow] = useState<T | null>(null);
  const [editRow, setEditRow] = useState<T | null>(null);
  const [deleteRow, setDeleteRow] = useState<T | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(rowKey(r)));
  const someSelected = rows.some((r) => selected.has(rowKey(r))) && !allSelected;

  const toggleSelect = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleAll = () => {
    setSelected((prev) => {
      if (rows.length > 0 && rows.every((r) => prev.has(rowKey(r)))) return new Set();
      return new Set(rows.map((r) => rowKey(r)));
    });
  };

  // Auto-wire from `crud` shorthand
  const effDelete =
    onDelete ?? (crud?.remove ? (r: T) => crud.remove!((x) => rowKey(x) === rowKey(r)) : undefined);
  const effDuplicate =
    onDuplicate ??
    (crud?.duplicate ? (r: T) => crud.duplicate!((x) => rowKey(x) === rowKey(r)) : undefined);
  const effEditFields = editFields ?? crud?.editFields;
  const effEdit =
    onEdit ??
    (crud?.update
      ? (r: T, v: Record<string, string>) =>
          crud.update!((x) => rowKey(x) === rowKey(r), v as Partial<T>)
      : undefined);

  const rowLabel = (row: T): string => {
    const r = row as unknown as Record<string, unknown>;
    for (const k of ["name", "title", "label", "platform", "code", "id"]) {
      const v = r[k];
      if (typeof v === "string" && v.trim()) return v;
      if (typeof v === "number") return String(v);
    }
    return rowKey(row);
  };

  const defaultMenu = (row: T): MenuAction[] => {
    const acts: MenuAction[] = [
      {
        label: "দেখুন / View",
        icon: <Eye className="h-3.5 w-3.5" />,
        onClick: () => setViewRow(row),
      },
    ];
    if (effEditFields && effEdit)
      acts.push({
        label: "সম্পাদনা / Edit",
        icon: <Pencil className="h-3.5 w-3.5" />,
        onClick: () => setEditRow(row),
      });
    if (effDuplicate)
      acts.push({
        label: "কপি / Duplicate",
        icon: <Copy className="h-3.5 w-3.5" />,
        onClick: () => effDuplicate(row),
      });
    if (effDelete)
      acts.push({
        label: "মুছুন / Delete",
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        onClick: () => setDeleteRow(row),
      });
    return acts;
  };

  return (
    <div className="admin-data-table overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
      {selectable && (
        <div className="flex items-center gap-2 border-b border-border px-4 py-2 text-xs">
          <button
            onClick={toggleAll}
            className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground hover:text-foreground"
          >
            {allSelected ? (
              <CheckSquare className="h-4 w-4" />
            ) : someSelected ? (
              <div className="grid h-4 w-4 place-items-center rounded border border-current bg-current/30">
                <div className="h-2 w-2 bg-current" />
              </div>
            ) : (
              <Square className="h-4 w-4" />
            )}
            {t("সব নির্বাচন", "Select all")}
          </button>
          <span className="ml-auto text-muted-foreground">
            {selected.size} {t("নির্বাচিত", "selected")}
          </span>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#ED1C24]/20 bg-muted/60 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              {selectable && (
                <th className="w-10 px-4 py-3">
                  <button onClick={toggleAll} aria-label={t("সব নির্বাচন", "Select all")}>
                    {allSelected ? (
                      <CheckSquare className="h-4 w-4" />
                    ) : someSelected ? (
                      <div className="grid h-4 w-4 place-items-center rounded border border-current bg-current/30">
                        <div className="h-2 w-2 bg-current" />
                      </div>
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>
                </th>
              )}
              {columns.map((c) => (
                <th
                  key={String(c.key)}
                  className={`px-4 py-3 font-semibold ${c.hideOnMobile ? "hidden md:table-cell" : ""}`}
                >
                  {pick(c.label)}
                </th>
              ))}
              <th className="w-10 px-4 py-3" />
            </tr>
          </thead>
          <tbody>
              {loading ? (
                <tr className="admin-table-loading">
                  <td colSpan={columns.length + 1 + (selectable ? 1 : 0)} className="p-0">
                    <SkeletonTable rows={5} />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + 1 + (selectable ? 1 : 0)}
                  className="px-4 py-2"
                >
                  <EmptyState
                    icon={<Inbox className="h-5 w-5" />}
                    title={t("কোনো তথ্য নেই", "No data")}
                    description={t(
                      "এখানে এখনো কিছু যোগ করা হয়নি — নতুন যোগ করলে এখানে দেখাবে।",
                      "Nothing has been added here yet — new items will show up here.",
                    )}
                  />
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className="border-t border-border transition-colors hover:bg-muted/50"
                >
                  {selectable && (
                    <td data-label="" className="px-4 py-3">
                      <button
                        onClick={() => toggleSelect(rowKey(row))}
                        aria-label={t("নির্বাচন", "Select")}
                      >
                        {selected.has(rowKey(row)) ? (
                          <CheckSquare className="h-4 w-4" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>
                    </td>
                  )}
                  {columns.map((c) => (
                    <td
                      key={String(c.key)}
                      data-label={pick(c.label)}
                      className={`px-4 py-3 ${c.hideOnMobile ? "hidden md:table-cell" : ""}`}
                    >
                      {c.render
                        ? c.render(row)
                        : String((row as Record<string, unknown>)[c.key as string] ?? "")}
                    </td>
                  ))}
                  <td data-label="" className="admin-table-actions px-4 py-3">
                    {(() => {
                      const rowActions = menuFor?.(row) ?? defaultMenu(row);
                      const quickEdit = rowActions.find(
                        (a) =>
                          !a.danger &&
                          typeof a.onClick === "function" &&
                          /\bedit\b|সম্পাদনা/i.test(a.label),
                      );
                      return (
                        <div className="flex items-center justify-end gap-1.5">
                          {quickEdit && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                quickEdit.onClick?.();
                              }}
                              title={t("সম্পাদনা", "Edit")}
                              aria-label={t("সম্পাদনা", "Edit")}
                              className="grid h-10 w-10 touch-manipulation select-none place-items-center rounded-full border border-border bg-background text-muted-foreground shadow-sm outline-none hover:border-[#ED1C24]/40 hover:bg-[#ED1C24]/5 hover:text-[#ED1C24] sm:h-8 sm:w-8"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <ThreeDotMenu actions={rowActions} />
                        </div>
                      );
                    })()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {viewRow && (
        <ViewDialog
          title={t("রেকর্ড বিস্তারিত", "Record details")}
          row={viewRow as unknown as Record<string, unknown>}
          onClose={() => setViewRow(null)}
        />
      )}
      {editRow && effEditFields && effEdit && (
        <CrudDialog
          key={`edit:${rowKey(editRow)}`}
          draftKey={`edit:${rowKey(editRow)}`}
          title={editTitle}
          fields={effEditFields}
          initial={Object.fromEntries(
            Object.entries(editRow as unknown as Record<string, unknown>).map(([k, v]) => [
              k,
              toFieldValue(v),
            ]),
          )}
          onClose={() => setEditRow(null)}
          onSubmit={(v) => {
            effEdit(editRow, v);
            setEditRow(null);
          }}
        />
      )}
      {deleteRow && effDelete && (
        <ConfirmDialog
          tone="danger"
          title={t("মুছে ফেলার নিশ্চিতকরণ", "Confirm Delete")}
          message={
            <>
              {t(
                "আপনি কি নিশ্চিত যে এই রেকর্ডটি মুছে ফেলতে চান?",
                "Are you sure you want to delete this record?",
              )}
              <div className="mt-3 rounded-2xl bg-muted px-4 py-3 text-sm font-semibold text-foreground">
                {rowLabel(deleteRow)}
              </div>
              <div className="mt-2 text-[11px] text-muted-foreground">
                {t("এই কাজটি পূর্বাবস্থায় ফেরানো যাবে না।", "This action cannot be undone.")}
              </div>
            </>
          }
          confirmLabel={t("মুছে ফেলুন", "Delete")}
          cancelLabel={t("বাতিল", "Cancel")}
          onCancel={() => setDeleteRow(null)}
          onConfirm={() => {
            effDelete(deleteRow);
            setDeleteRow(null);
          }}
        />
      )}
    </div>
  );
}

/* ————————— Stat card ————————— */
const TINT_ACCENT: Record<string, string> = {
  "kpi-lavender": "bg-[#ED1C24]/10 text-[#ED1C24] dark:bg-[#ED1C24]/15 dark:text-red-300",
  "kpi-mint": "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  "kpi-sky": "bg-sky-500/10 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  "kpi-peach": "bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
};

export function StatCard({
  bn,
  en,
  value,
  delta,
  tint = "kpi-lavender",
  icon,
}: {
  bn: string;
  en: string;
  value: string;
  delta?: string;
  tint?: string;
  icon?: ReactNode;
}) {
  const { lang } = useLang();
  const primary = lang === "bn" ? bn : en;
  const secondary = lang === "bn" ? en : bn;
  const positive = !delta?.trim().startsWith("−") && !delta?.trim().startsWith("-");
  const animatedValue = useCountUpValue(value);
  return (
    <Tilt className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)] transition-shadow hover:shadow-[0_2px_4px_rgb(15_23_42/0.06),0_16px_36px_rgb(15_23_42/0.12)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {secondary}
          </div>
          <div className="mt-0.5 truncate text-[13px] font-medium text-foreground/85">{primary}</div>
          <div className="mt-2 truncate text-[26px] font-bold leading-none tracking-tight tabular-nums md:text-[30px]">
            {animatedValue}
          </div>
          {delta && (
            <div
              className={`mt-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${positive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-red-500/10 text-red-700 dark:text-red-300"}`}
            >
              {delta}
            </div>
          )}
        </div>
        {icon && (
          <div className={`icon-tile-3d grid h-11 w-11 shrink-0 place-items-center rounded-xl ${TINT_ACCENT[tint] ?? "bg-[#ED1C24]/10 text-[#ED1C24] dark:bg-[#ED1C24]/15 dark:text-red-300"}`}>
            {icon}
          </div>
        )}
      </div>
    </Tilt>
  );
}

/* ————————— Status pill ————————— */
const STATUS_STYLE: Record<string, string> = {
  সফল: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-emerald-500/25",
  চলমান: "bg-sky-500/10 text-sky-700 dark:text-sky-300 ring-sky-500/25",
  বাতিল: "bg-red-500/10 text-red-700 dark:text-red-300 ring-red-500/25",
  সক্রিয়: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-emerald-500/25",
  নিষ্ক্রিয়: "bg-slate-500/10 text-slate-600 dark:text-slate-300 ring-slate-500/25",
  অপেক্ষমান: "bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-amber-500/25",
  active: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-emerald-500/25",
  inactive: "bg-slate-500/10 text-slate-600 dark:text-slate-300 ring-slate-500/25",
  pending: "bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-amber-500/25",
  processing: "bg-sky-500/10 text-sky-700 dark:text-sky-300 ring-sky-500/25",
  complete: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-emerald-500/25",
  cancelled: "bg-red-500/10 text-red-700 dark:text-red-300 ring-red-500/25",
  banned: "bg-red-500/10 text-red-700 dark:text-red-300 ring-red-500/25",
};
const STATUS_EN: Record<string, string> = {
  সফল: "Success",
  চলমান: "Ongoing",
  বাতিল: "Cancelled",
  সক্রিয়: "Active",
  নিষ্ক্রিয়: "Inactive",
  অপেক্ষমান: "Pending",
  active: "Active",
  inactive: "Inactive",
  pending: "Pending",
  processing: "Processing",
  complete: "Complete",
  cancelled: "Cancelled",
  banned: "Banned",
};
export function StatusPill({ status }: { status: string }) {
  const { lang } = useLang();
  const label = lang === "en" && STATUS_EN[status] ? STATUS_EN[status] : status;
  // Live/in-progress statuses get a gently pulsing dot; settled ones stay still.
  const pulsing = ["চলমান", "অপেক্ষমান", "processing", "pending"].includes(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${STATUS_STYLE[status] ?? "bg-slate-500/10 text-slate-600 dark:text-slate-300 ring-slate-500/25"}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full bg-current ${pulsing ? "v9-pulse-dot" : ""}`} />
      {label}
    </span>
  );
}

/* ————————— Field row for settings/config ————————— */
export function FieldRow({
  bn,
  en,
  hint,
  hintEn,
  children,
}: {
  bn: string;
  en: string;
  hint?: string;
  hintEn?: string;
  children: ReactNode;
}) {
  const { lang } = useLang();
  const primary = lang === "bn" ? bn : en;
  const secondary = lang === "bn" ? en : bn;
  const h = lang === "bn" ? hint : (hintEn ?? hint);
  return (
    <div className="grid gap-3 border-t border-border py-4 first:border-t-0 first:pt-0 md:grid-cols-[1fr_1.4fr] md:items-center">
      <div>
        <div className="text-sm font-semibold">
          {primary}{" "}
          <span className="text-[11px] font-normal text-muted-foreground">/ {secondary}</span>
        </div>
        {h && <div className="mt-0.5 text-[11px] text-muted-foreground">{h}</div>}
      </div>
      <div>{children}</div>
    </div>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`h-10 w-full rounded-lg border border-border bg-background px-3 text-sm shadow-sm outline-none placeholder:text-muted-foreground focus:border-[#ED1C24]/60 focus:ring-2 focus:ring-[#ED1C24]/25 ${props.className ?? ""}`}
    />
  );
}
export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm shadow-sm outline-none placeholder:text-muted-foreground focus:border-[#ED1C24]/60 focus:ring-2 focus:ring-[#ED1C24]/25 ${props.className ?? ""}`}
    />
  );
}

export function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-[#ED1C24] dark:bg-[#ED1C24]" : "border border-border bg-slate-200 dark:bg-white/10"}`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${checked ? "left-[22px]" : "left-0.5"}`}
      />
    </button>
  );
}

/* ————————— Export helpers ————————— */
export function downloadCsv(rows: unknown[], filename: string) {
  const headers = Object.keys(rows[0] ?? {});
  const csv = [
    headers.join(","),
    ...rows.map((row) =>
      headers.map((h) => JSON.stringify((row as Record<string, unknown>)[h] ?? "")).join(","),
    ),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadJson(rows: unknown[], filename: string) {
  const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
