"use client";

import { useMemo, useState } from "react";

import { useApi } from "@/lib/api";
import { matchesProduct } from "@/lib/format";
import type { Product } from "@/lib/types";

/** Type-ahead over the whole catalogue (loaded once). */
export function ProductPicker({
  onPick,
  placeholder = "Add a medicine: brand, salt or barcode",
  exclude = [],
  autoFocus,
}: {
  onPick: (p: Product) => void;
  placeholder?: string;
  exclude?: number[];
  autoFocus?: boolean;
}) {
  const { data } = useApi<Product[]>("/api/products?limit=2000", { revalidateOnFocus: false });
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t || !data) return [];
    const exact = data.filter((p) => p.barcode === q.trim());
    if (exact.length) return exact;
    return data.filter((p) => !exclude.includes(p.id) && matchesProduct(p, t)).slice(0, 8);
  }, [q, data, exclude]);

  function pick(p: Product) {
    onPick(p);
    setQ("");
    setCursor(0);
  }

  return (
    <div className="relative">
      <input
        className="input"
        value={q}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => {
          setQ(e.target.value);
          setCursor(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setCursor((c) => Math.min(c + 1, matches.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setCursor((c) => Math.max(c - 1, 0));
          } else if (e.key === "Enter" && matches[cursor]) {
            e.preventDefault();
            pick(matches[cursor]);
          }
        }}
      />
      {matches.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-foil-200 bg-white py-1 shadow-lift dark:bg-[#10231f]" role="listbox">
          {matches.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === cursor}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                onMouseEnter={() => setCursor(i)}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${i === cursor ? "bg-mint-50 dark:bg-white/10" : ""}`}
              >
                <span>
                  <span className="font-medium text-pine-900 dark:text-white">{p.display_name}</span>
                  <span className="block text-xs text-pine-700/60">{p.generic} {p.manufacturer && `, ${p.manufacturer}`}</span>
                </span>
                <span className="text-xs text-pine-700/60">{p.stock_text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
