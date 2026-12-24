"use client";

import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  forwardRef,
  useEffect,
  useId,
} from "react";


type Variant = "primary" | "secondary" | "ghost" | "danger" | "dark";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-mint-600 text-white hover:bg-mint-700",
  dark: "bg-pine-900 text-white hover:bg-pine-800",
  secondary:
    "bg-white text-pine-900 ring-1 ring-inset ring-foil-300 hover:bg-foil-50 dark:bg-white/5 dark:text-foil-100 dark:ring-white/15 dark:hover:bg-white/10",
  ghost: "text-pine-700 hover:bg-pine-900/5 dark:text-foil-300 dark:hover:bg-white/10",
  danger: "bg-recall-600 text-white hover:bg-recall-700",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, icon, className, children, disabled, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-55",
        size === "sm" && "h-8 px-3 text-xs",
        size === "md" && "h-10 px-4 text-sm",
        size === "lg" && "h-12 px-6 text-base",
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export function Field({
  label,
  error,
  hint,
  children,
  className,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: (id: string) => ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {children(id)}
      {hint && !error && <p className="mt-1 text-xs text-pine-700/70">{hint}</p>}
      {error && <p className="mt-1 text-xs text-recall-600">{error}</p>}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...props },
  ref,
) {
  return <input ref={ref} className={clsx("input", className)} {...props} />;
});

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={clsx("input appearance-none bg-[length:16px] pr-8", className)} {...props}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={clsx("input min-h-20 resize-y", className)} {...props} />;
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={clsx("panel", className)}>{children}</div>;
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="font-display text-[2rem] leading-tight font-semibold tracking-tight text-pine-900 dark:text-white">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-pine-700/70 dark:text-foil-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        className ?? "bg-foil-100 text-pine-700 ring-foil-300/60 dark:bg-white/10 dark:text-foil-300",
      )}
    >
      {children}
    </span>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-pine-700/70" role="status">
      <Loader2 className="size-5 animate-spin text-mint-600" aria-hidden />
      {label}…
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-lg bg-black/[0.06] dark:bg-white/10", className)} />;
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 grid size-12 place-items-center rounded-full bg-pine-50 text-pine-700 dark:bg-white/10 dark:text-mint-300">
        {icon}
      </div>
      <h3 className="font-semibold text-pine-900 dark:text-white">{title}</h3>
      {text && <p className="mt-1 max-w-sm text-sm text-pine-700/70">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorNote({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-lg border border-recall-100 bg-recall-50 px-3 py-2 text-sm text-recall-700">
      {message}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
          <motion.div
            className="absolute inset-0 bg-pine-950/45 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={clsx(
              "relative max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-6 shadow-2xl sm:rounded-2xl dark:bg-[#10231f]",
              wide ? "sm:max-w-3xl" : "sm:max-w-lg",
            )}
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: "spring", damping: 26, stiffness: 320 }}
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <h2 className="font-display text-xl font-semibold text-pine-900 dark:text-white">{title}</h2>
              <button onClick={onClose} className="rounded-lg p-1 text-foil-400 hover:bg-black/5" aria-label="Close">
                <X className="size-5" />
              </button>
            </div>
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="flex items-center justify-between border-t border-foil-200 px-4 py-3 text-sm text-pine-700/70 dark:border-white/10">
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex gap-1">
        <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="size-4" />
        </Button>
        <Button variant="ghost" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = "plain",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "plain" | "good" | "warn" | "bad";
}) {
  const bar = { plain: "bg-foil-300", good: "bg-mint-500", warn: "bg-amber-450", bad: "bg-recall-500" }[tone];
  return (
    <div className="panel relative overflow-hidden p-5">
      <span className={clsx("absolute inset-y-0 left-0 w-1", bar)} aria-hidden />
      <p className="text-sm text-pine-700/80 dark:text-foil-400">{label}</p>
      <p className="mt-2 font-display text-3xl font-semibold tracking-tight text-pine-900 tabular-nums dark:text-white">
        {value}
      </p>
      {hint && <div className="mt-1 text-xs text-pine-700/70 dark:text-foil-400">{hint}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number }[];
}) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto rounded-lg bg-pine-900/[0.05] p-1 dark:bg-white/5" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            "rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition",
            value === o.value
              ? "bg-white text-pine-900 shadow-sm dark:bg-white/15 dark:text-white"
              : "text-pine-700/70 hover:text-pine-900 dark:text-foil-400 dark:hover:text-white",
          )}
        >
          {o.label}
          {o.count !== undefined && <span className="ml-1.5 text-xs text-foil-400 tabular-nums">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Batch number and expiry printed like the stamp on a strip. Colour shows how close expiry is. */
export function ExpiryStamp({
  batch,
  expiry,
  state,
  compact,
}: {
  batch?: string | null;
  expiry: string | null | undefined;
  state?: "fresh" | "near" | "expired" | string;
  compact?: boolean;
}) {
  if (!expiry) return <span className="text-foil-400">-</span>;
  const [y, m] = expiry.split("-");
  const tone =
    state === "expired"
      ? "border-recall-500/40 bg-recall-50 text-recall-700"
      : state === "near"
        ? "border-amber-450/50 bg-amber-50 text-amber-800"
        : "border-foil-300 bg-foil-50 text-pine-700 dark:bg-white/5 dark:text-foil-300";
  return (
    <span className={clsx("stamp inline-flex items-center gap-2 rounded border px-1.5 py-0.5 text-[11px] whitespace-nowrap", tone)}>
      {batch && !compact && <span>B {batch}</span>}
      <span>EXP {m}/{y.slice(2)}</span>
    </span>
  );
}

const SCHEDULE: Record<string, { label: string; tone: string }> = {
  rx: { label: "Rx", tone: "bg-pine-50 text-pine-800 ring-pine-300/50" },
  controlled: { label: "Controlled", tone: "bg-recall-50 text-recall-700 ring-recall-500/25" },
};

export function ScheduleBadge({ schedule }: { schedule: string }) {
  const s = SCHEDULE[schedule];
  if (!s) return null;
  return <Badge className={s.tone}>{s.label}</Badge>;
}

export function StockBadge({ status, text }: { status: string; text: string }) {
  const tone =
    status === "out"
      ? "bg-recall-50 text-recall-700 ring-recall-500/25"
      : status === "low"
        ? "bg-amber-50 text-amber-800 ring-amber-450/30"
        : "bg-mint-50 text-mint-700 ring-mint-500/20";
  return <Badge className={tone}>{status === "out" ? "Out of stock" : text}</Badge>;
}
