import clsx from "clsx";

/** A capsule split in two: pine for stock, mint for a safe sale. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={clsx("size-8", className)} aria-hidden>
      <rect width="32" height="32" rx="9" fill="#0e3b34" />
      <g transform="rotate(-40 16 16)">
        <rect x="6" y="11.5" width="20" height="9" rx="4.5" fill="#e8f3ef" />
        <path d="M16 11.5h5.5a4.5 4.5 0 0 1 0 9H16z" fill="#2fb58d" />
      </g>
    </svg>
  );
}

export function Logo({ light, className }: { light?: boolean; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-2.5", className)}>
      <Mark />
      <span className={clsx("font-display text-[19px] font-semibold tracking-tight", light ? "text-white" : "text-pine-900 dark:text-white")}>
        PharmaStock
      </span>
    </span>
  );
}
