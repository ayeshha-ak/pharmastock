import type { Num } from "./types";

export const n = (v: Num | null | undefined): number => (v === null || v === undefined ? 0 : Number(v));

export function money(v: Num | null | undefined, currency = "PKR", decimals = 0): string {
  return `${currency} ${n(v).toLocaleString("en-PK", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

/** 1.2M, 340K: for charts and big numbers. */
export function compact(v: Num | null | undefined, currency = "PKR"): string {
  const x = n(v);
  const abs = Math.abs(x);
  const text =
    abs >= 1_000_000 ? `${(x / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M` : abs >= 10_000 ? `${Math.round(x / 1000)}K` : x.toLocaleString("en-PK", { maximumFractionDigits: 0 });
  return currency ? `${currency} ${text}` : text;
}

export function price(v: Num | null | undefined): string {
  return n(v).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }): string {
  if (!iso) return "-";
  const d = iso.length === 10 ? new Date(`${iso}T00:00:00`) : new Date(iso);
  return d.toLocaleDateString("en-GB", opts);
}

export function fmtTime(iso: string, tz?: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
}

export function fmtDateTime(iso: string | null | undefined, tz?: string): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
  });
}

export function todayIn(tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export const label = (s: string) => (s ? (s[0].toUpperCase() + s.slice(1)).replaceAll("_", " ") : s);

export const METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  mobile_wallet: "Mobile wallet",
  bank_transfer: "Bank transfer",
  credit: "Udhaar",
};

export const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  pharmacist: "Pharmacist",
  cashier: "Counter",
  storekeeper: "Store",
};

export const MOVEMENT_LABEL: Record<string, string> = {
  purchase: "Received",
  sale: "Sold",
  sale_return: "Returned by customer",
  supplier_return: "Sent to distributor",
  count: "Count correction",
  adjustment: "Adjustment",
  write_off: "Written off",
};

export const FORMS = ["tablet", "capsule", "syrup", "suspension", "injection", "drops", "cream", "inhaler", "sachet", "device", "other"];

export function newRef(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID().replaceAll("-", "");
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/** Every word typed must appear in the brand, strength or salt: "para 500", "omez 20" and "metformin" all work. */
export function matchesProduct(p: { brand: string; strength: string; generic: string; manufacturer?: string }, q: string): boolean {
  const hay = `${p.brand} ${p.strength} ${p.generic} ${p.manufacturer ?? ""}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
