"use client";

import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, BookPlus, CheckCircle2, Minus, Plus, Printer, Search, Snowflake, Trash2, UserPlus, UserRound, WifiOff, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Button, ErrorNote, ExpiryStamp, Field, Input, Modal, ScheduleBadge } from "@/components/ui";
import { ApiError, api, post, qs } from "@/lib/api";
import { METHOD_LABEL, matchesProduct, money, n, newRef, price } from "@/lib/format";
import { queueBill } from "@/lib/offline";
import type { Customer, Product, Sale } from "@/lib/types";

type Unit = "pack" | "strip" | "unit";
interface Line {
  product: Product;
  quantity: number;
  unit: Unit;
  discount: number;
}

const CACHE_KEY = "ps-catalog-cache";

function unitsPer(p: Product, unit: Unit) {
  return unit === "pack" ? p.pack_size : unit === "strip" ? (p.strip_size ?? 1) : 1;
}

function unitName(p: Product, unit: Unit) {
  if (unit === "pack") return p.pack_label;
  if (unit === "strip") return "strip";
  return p.unit_label;
}

function unitOptions(p: Product): Unit[] {
  const out: Unit[] = [];
  if (p.strip_size && p.strip_size > 1 && p.strip_size < p.pack_size) out.push("strip");
  if (p.pack_size > 1 && p.sell_loose) out.push("unit");
  out.push("pack");
  return out;
}

function defaultUnit(p: Product): Unit {
  return unitOptions(p)[0];
}

function lineTotal(l: Line) {
  const gross = n(l.product.unit_mrp) * unitsPer(l.product, l.unit) * l.quantity;
  return gross - (gross * l.discount) / 100;
}

/** Search in memory: barcode exact, then brand prefix, then brand or salt anywhere. Works offline. */
function searchCatalog(products: Product[], q: string): Product[] {
  const term = q.trim().toLowerCase();
  if (!term) return [];
  const exact = products.filter((p) => p.barcode === q.trim());
  if (exact.length) return exact;
  const first = term.split(/\s+/)[0];
  const prefix = products.filter((p) => p.brand.toLowerCase().startsWith(first) && matchesProduct(p, term));
  const rest = products.filter((p) => !prefix.includes(p) && matchesProduct(p, term));
  return [...prefix, ...rest].slice(0, 12);
}

export default function CounterPage() {
  const { user, company } = useSession();
  const toast = useToast();
  const cur = company.currency;
  const searchRef = useRef<HTMLInputElement>(null);
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [method, setMethod] = useState("cash");
  const [tendered, setTendered] = useState("");
  const [rx, setRx] = useState({ doctor_name: "", patient_name: "", prescription_ref: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ sale?: Sale; offline?: boolean; total: number; change: number } | null>(null);
  const [subsFor, setSubsFor] = useState<Product | null>(null);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [clientRef, setClientRef] = useState(newRef);

  const loadCatalog = useCallback(async () => {
    try {
      const products = await api<Product[]>("/api/products?limit=2000");
      setCatalog(products);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(products));
      } catch {}
    } catch {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) setCatalog(JSON.parse(cached));
      } catch {}
    }
  }, []);

  useEffect(() => {
    loadCatalog();
    const t = setInterval(loadCatalog, 120_000);
    return () => clearInterval(t);
  }, [loadCatalog]);

  const results = useMemo(() => searchCatalog(catalog, q), [catalog, q]);
  useEffect(() => setCursor(0), [q]);

  const total = lines.reduce((s, l) => s + lineTotal(l), 0);
  const gross = lines.reduce((s, l) => s + n(l.product.unit_mrp) * unitsPer(l.product, l.unit) * l.quantity, 0);
  const needsRx = lines.some((l) => l.product.schedule !== "otc");
  const controlled = lines.some((l) => l.product.schedule === "controlled");
  const cold = lines.some((l) => l.product.cold_chain);
  const cautions = Array.from(new Set(lines.map((l) => l.product.caution).filter(Boolean)));
  const change = method === "cash" && tendered ? n(tendered) - total : 0;
  const maxDiscount = user.role === "owner" ? 100 : user.role === "cashier" ? n(company.cashier_max_discount) : n(company.staff_max_discount);

  function add(p: Product) {
    if (p.stock === 0) {
      setSubsFor(p);
      return;
    }
    setLines((ls) => {
      const existing = ls.findIndex((l) => l.product.id === p.id);
      if (existing >= 0) return ls.map((l, i) => (i === existing ? { ...l, quantity: l.quantity + 1 } : l));
      return [...ls, { product: p, quantity: 1, unit: defaultUnit(p), discount: 0 }];
    });
    setQ("");
    searchRef.current?.focus();
  }

  function update(i: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  function reset() {
    setLines([]);
    setCustomer(null);
    setMethod("cash");
    setTendered("");
    setRx({ doctor_name: "", patient_name: "", prescription_ref: "" });
    setError(null);
    setDone(null);
    setClientRef(newRef());
    setTimeout(() => searchRef.current?.focus(), 50);
  }

  async function complete() {
    if (!lines.length || busy) return;
    setError(null);
    const over = lines.find((l) => unitsPer(l.product, l.unit) * l.quantity > l.product.stock);
    if (over && navigator.onLine) {
      setError(`Only ${over.product.stock_text} of ${over.product.display_name} in stock.`);
      return;
    }
    const body = {
      client_ref: clientRef,
      lines: lines.map((l) => ({ product_id: l.product.id, quantity: l.quantity, unit: l.unit, discount_percent: l.discount })),
      payment_method: method,
      tendered: method === "cash" && tendered ? n(tendered) : 0,
      customer_id: customer?.id ?? null,
      ...rx,
    };
    setBusy(true);
    try {
      if (!navigator.onLine) throw new TypeError("offline");
      const sale = await post<Sale>("/api/sales", body);
      setDone({ sale, total: n(sale.total), change: n(sale.change) });
      loadCatalog();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        // Network down: keep the bill on this computer and upload it later.
        queueBill({ ...body, offline: true, sold_at: new Date().toISOString(), total_preview: total } as never);
        setDone({ offline: true, total, change: Math.max(change, 0) });
      }
    } finally {
      setBusy(false);
    }
  }

  // Keyboard: F2 search, arrows + Enter in results, F9 pay, Escape clears.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "F9") {
        e.preventDefault();
        if (done) reset();
        else complete();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function onSearchKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter" && results[cursor]) {
      e.preventDefault();
      add(results[cursor]);
    } else if (e.key === "Escape") {
      setQ("");
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_440px]">
      {/* Left: search */}
      <section aria-label="Find medicine" className="min-w-0">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="font-display text-[2rem] leading-tight font-semibold tracking-tight text-pine-900 dark:text-white">Counter</h1>
          <p className="hidden text-xs text-pine-700/70 sm:block">
            <kbd className="stamp rounded bg-pine-900 px-1.5 py-0.5 text-white">F2</kbd> search{" "}
            <kbd className="stamp ml-2 rounded bg-pine-900 px-1.5 py-0.5 text-white">F9</kbd> take payment
          </p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-foil-400" aria-hidden />
          <input
            ref={searchRef}
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder="Brand, salt or scan a barcode"
            aria-label="Search medicines"
            aria-controls="results"
            className="h-14 w-full rounded-2xl border border-foil-300 bg-white pr-4 pl-12 text-lg text-pine-900 shadow-lift placeholder:text-foil-400 focus:border-mint-500 focus:ring-4 focus:ring-mint-500/15 focus:outline-none dark:border-white/15 dark:bg-white/5 dark:text-white"
          />
        </div>

        <div id="results" role="listbox" aria-label="Search results" className="mt-3 space-y-2">
          {q && results.length === 0 && (
            <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
              <p className="text-sm text-pine-800">No medicine called &ldquo;{q}&rdquo; in the catalogue.</p>
              <ShortBookButton name={q} onDone={() => setQ("")} />
            </div>
          )}
          {results.map((p, i) => (
            <button
              key={p.id}
              role="option"
              aria-selected={i === cursor}
              onMouseEnter={() => setCursor(i)}
              onClick={() => add(p)}
              className={clsx(
                "panel flex w-full items-center gap-4 p-4 text-left transition",
                i === cursor ? "border-mint-500 ring-4 ring-mint-500/10" : "hover:border-foil-300",
                p.stock === 0 && "bg-recall-50/40",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-pine-900 dark:text-white">{p.display_name}</span>
                  <ScheduleBadge schedule={p.schedule} />
                  {p.cold_chain && <Snowflake className="size-4 text-sky-600" aria-label="Keep in fridge" />}
                </div>
                <p className="truncate text-sm text-pine-700/70">
                  {p.generic || "No salt recorded"}
                  {p.rack && <span className="ml-2 rounded bg-foil-100 px-1.5 py-0.5 text-xs text-pine-800 dark:bg-white/10">Rack {p.rack}</span>}
                </p>
              </div>
              <div className="text-right">
                <p className={clsx("text-sm font-medium tabular-nums", p.stock === 0 ? "text-recall-600" : p.status === "low" ? "text-amber-700" : "text-mint-700")}>
                  {p.stock === 0 ? "Out of stock" : p.stock_text}
                </p>
                <div className="mt-1 flex items-center justify-end gap-2">
                  <span className="text-xs text-pine-700/70 tabular-nums">
                    {cur} {price(p.pack_mrp)} / {p.pack_label}
                  </span>
                  {p.nearest_expiry && <ExpiryStamp expiry={p.nearest_expiry} compact />}
                </div>
              </div>
            </button>
          ))}
          {!q && lines.length > 0 && <QuickPicks catalog={catalog} onPick={add} />}
          {!q && lines.length === 0 && (
            <div className="rounded-2xl border border-dashed border-foil-300 px-6 py-14 text-center text-sm text-pine-700/70">
              Start typing a brand like <span className="font-medium text-pine-900">para</span>, a salt like{" "}
              <span className="font-medium text-pine-900">omeprazole</span>, or scan a box.
            </div>
          )}
        </div>
      </section>

      {/* Right: the bill */}
      <section aria-label="Bill" className="xl:sticky xl:top-6 xl:self-start">
        <div className="panel overflow-hidden">
          <AnimatePresence mode="wait">
            {done ? (
              <motion.div key="done" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="p-6 text-center">
                {done.offline ? <WifiOff className="mx-auto size-10 text-amber-450" /> : <CheckCircle2 className="mx-auto size-10 text-mint-600" />}
                <p className="mt-3 font-display text-2xl font-semibold text-pine-900 dark:text-white">{done.offline ? "Saved on this computer" : done.sale?.number}</p>
                <p className="mt-1 text-sm text-pine-700/70">
                  {done.offline ? "It uploads by itself when the internet is back." : `${METHOD_LABEL[done.sale?.payment_method ?? "cash"]}, ${money(done.total, cur, 2)}`}
                </p>
                {done.change > 0 && (
                  <div className="mx-auto mt-5 w-fit rounded-2xl bg-mint-50 px-6 py-3 dark:bg-mint-500/10">
                    <p className="text-xs text-mint-700">Change to give</p>
                    <p className="font-display text-3xl font-semibold text-mint-700 tabular-nums">{money(done.change, cur)}</p>
                  </div>
                )}
                {done.sale?.lines.some((l) => l.needs_review) && <p className="mt-3 text-sm text-recall-700">Part of this bill was sold without recorded stock and needs a check.</p>}
                <div className="mt-6 flex justify-center gap-2">
                  {done.sale && (
                    <a href={`/api/sales/${done.sale.id}/receipt.pdf`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-sm font-medium text-pine-900 ring-1 ring-foil-300 hover:bg-foil-50">
                      <Printer className="size-4" /> Print receipt
                    </a>
                  )}
                  <Button onClick={reset}>Next bill (F9)</Button>
                </div>
              </motion.div>
            ) : (
              <motion.div key="bill" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="flex items-center justify-between border-b border-foil-200 px-5 py-3 dark:border-white/10">
                  <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Bill</h2>
                  {customer ? (
                    <span className="flex items-center gap-2 rounded-full bg-pine-50 py-1 pr-1 pl-3 text-sm text-pine-900 dark:bg-white/10 dark:text-white">
                      <UserRound className="size-4" /> {customer.full_name}
                      <button onClick={() => setCustomer(null)} className="rounded-full p-0.5 hover:bg-black/10" aria-label="Remove customer">
                        <X className="size-3.5" />
                      </button>
                    </span>
                  ) : (
                    <Button size="sm" variant="ghost" icon={<UserPlus className="size-4" />} onClick={() => setCustomerOpen(true)}>
                      Customer
                    </Button>
                  )}
                </div>

                {customer?.allergies && (
                  <div className="flex gap-2 border-b border-recall-100 bg-recall-50 px-5 py-2.5 text-sm text-recall-700" role="alert">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" /> Allergic to {customer.allergies}
                  </div>
                )}

                <ul className="max-h-[42vh] divide-y divide-foil-100 overflow-y-auto dark:divide-white/5">
                  {lines.length === 0 && <li className="px-5 py-10 text-center text-sm text-pine-700/60">Nothing on the bill yet.</li>}
                  {lines.map((l, i) => {
                    const units = unitsPer(l.product, l.unit) * l.quantity;
                    const over = units > l.product.stock;
                    return (
                      <motion.li key={l.product.id} layout initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} className="px-5 py-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-pine-900 dark:text-white">{l.product.display_name}</p>
                            <p className={clsx("text-xs", over ? "text-recall-600" : "text-pine-700/60")}>
                              {units} {l.product.unit_label}
                              {units === 1 ? "" : "s"} {over ? `(only ${l.product.stock_text} left)` : ""}
                            </p>
                          </div>
                          <p className="text-sm font-medium text-pine-900 tabular-nums dark:text-white">{price(lineTotal(l))}</p>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <div className="flex items-center rounded-lg ring-1 ring-foil-300">
                            <button className="p-1.5 hover:bg-foil-50" onClick={() => (l.quantity > 1 ? update(i, { quantity: l.quantity - 1 }) : setLines((ls) => ls.filter((_, j) => j !== i)))} aria-label="One less">
                              <Minus className="size-3.5" />
                            </button>
                            <input
                              className="w-10 bg-transparent text-center text-sm tabular-nums focus:outline-none"
                              value={l.quantity}
                              inputMode="numeric"
                              aria-label="Quantity"
                              onChange={(e) => update(i, { quantity: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) })}
                            />
                            <button className="p-1.5 hover:bg-foil-50" onClick={() => update(i, { quantity: l.quantity + 1 })} aria-label="One more">
                              <Plus className="size-3.5" />
                            </button>
                          </div>
                          <div className="flex rounded-lg bg-pine-900/[0.05] p-0.5 dark:bg-white/5" role="radiogroup" aria-label="Sell by">
                            {unitOptions(l.product).map((u) => (
                              <button
                                key={u}
                                role="radio"
                                aria-checked={l.unit === u}
                                onClick={() => update(i, { unit: u })}
                                className={clsx("rounded-md px-2 py-1 text-xs", l.unit === u ? "bg-white font-medium text-pine-900 shadow-sm dark:bg-white/20 dark:text-white" : "text-pine-700/70")}
                              >
                                {unitName(l.product, u)}
                              </button>
                            ))}
                          </div>
                          {maxDiscount > 0 && (l.product.max_discount === null || n(l.product.max_discount) > 0) && (
                            <label className="flex items-center gap-1 text-xs text-pine-700/70">
                              Off
                              <input
                                className="w-10 rounded-md border border-foil-300 bg-white px-1 py-0.5 text-center tabular-nums dark:bg-white/5"
                                value={l.discount || ""}
                                placeholder="0"
                                inputMode="decimal"
                                aria-label="Discount percent"
                                onChange={(e) => update(i, { discount: Math.min(Number(e.target.value) || 0, maxDiscount, l.product.max_discount === null ? 100 : n(l.product.max_discount)) })}
                              />
                              %
                            </label>
                          )}
                          <button className="ml-auto rounded p-1 text-foil-400 hover:bg-recall-50 hover:text-recall-600" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label={`Remove ${l.product.display_name}`}>
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </motion.li>
                    );
                  })}
                </ul>

                {(cautions.length > 0 || cold) && (
                  <div className="space-y-1 border-t border-amber-450/30 bg-amber-50 px-5 py-2.5 text-xs text-amber-900">
                    {cold && <p className="flex gap-1.5"><Snowflake className="size-3.5 shrink-0" /> Hand over cold items last, in a cool bag.</p>}
                    {cautions.map((c) => (
                      <p key={c} className="flex gap-1.5"><AlertTriangle className="size-3.5 shrink-0" /> {c}</p>
                    ))}
                  </div>
                )}

                {needsRx && (
                  <div className="space-y-2 border-t border-foil-200 bg-pine-50/60 px-5 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <p className="text-xs font-medium text-pine-900 dark:text-white">{controlled ? "Controlled medicine: these go in the register" : "Prescription medicine"}</p>
                    <Input placeholder="Doctor's name" value={rx.doctor_name} onChange={(e) => setRx({ ...rx, doctor_name: e.target.value })} aria-label="Doctor's name" />
                    {controlled && (
                      <div className="grid grid-cols-2 gap-2">
                        <Input placeholder="Patient's name" value={rx.patient_name} onChange={(e) => setRx({ ...rx, patient_name: e.target.value })} aria-label="Patient's name" />
                        <Input placeholder="Prescription no." value={rx.prescription_ref} onChange={(e) => setRx({ ...rx, prescription_ref: e.target.value })} aria-label="Prescription number" />
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-3 border-t border-foil-200 px-5 py-4 dark:border-white/10">
                  <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Payment">
                    {["cash", "card", "mobile_wallet", "credit"].map((m) => (
                      <button
                        key={m}
                        role="radio"
                        aria-checked={method === m}
                        disabled={m === "credit" && !customer}
                        title={m === "credit" && !customer ? "Choose a customer first" : undefined}
                        onClick={() => setMethod(m)}
                        className={clsx(
                          "rounded-lg px-2 py-2 text-xs font-medium transition disabled:opacity-40",
                          method === m ? "bg-pine-900 text-white" : "bg-foil-100 text-pine-800 hover:bg-foil-200 dark:bg-white/5 dark:text-foil-200",
                        )}
                      >
                        {METHOD_LABEL[m]}
                      </button>
                    ))}
                  </div>
                  {method === "cash" && (
                    <div className="flex items-center gap-2">
                      <Input placeholder="Cash received" inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value.replace(/[^\d.]/g, ""))} aria-label="Cash received" />
                      {[500, 1000, 5000].filter((v) => v >= total).slice(0, 2).map((v) => (
                        <button key={v} onClick={() => setTendered(String(v))} className="rounded-lg bg-foil-100 px-2.5 py-2 text-xs text-pine-800 hover:bg-foil-200 dark:bg-white/5 dark:text-foil-200">
                          {v.toLocaleString()}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="space-y-1 text-sm">
                    {gross !== total && (
                      <div className="flex justify-between text-pine-700/70">
                        <span>Discount</span>
                        <span className="tabular-nums">-{price(gross - total)}</span>
                      </div>
                    )}
                    {change > 0 && (
                      <div className="flex justify-between text-mint-700">
                        <span>Change</span>
                        <span className="tabular-nums">{price(change)}</span>
                      </div>
                    )}
                  </div>
                  <ErrorNote message={error} />
                  <button
                    onClick={complete}
                    disabled={!lines.length || busy}
                    className="flex w-full items-center justify-between rounded-xl bg-mint-600 px-5 py-4 text-white transition hover:bg-mint-700 disabled:opacity-40"
                  >
                    <span className="font-medium">{busy ? "Saving…" : "Take payment"}</span>
                    <span className="font-display text-2xl font-semibold tabular-nums">{money(total, cur, 2)}</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      <SubstitutesModal product={subsFor} onClose={() => setSubsFor(null)} onPick={(p) => { setSubsFor(null); add(p); }} />
      <CustomerModal open={customerOpen} onClose={() => setCustomerOpen(false)} onPick={(c) => { setCustomer(c); setCustomerOpen(false); if (c.allergies) toast(`${c.full_name} is allergic to ${c.allergies}`, "error"); }} />
    </div>
  );
}

function QuickPicks({ catalog, onPick }: { catalog: Product[]; onPick: (p: Product) => void }) {
  const [top, setTop] = useState<{ product: string }[]>([]);
  useEffect(() => {
    api<{ top_today: { product: string }[] }>("/api/dashboard").then((d) => setTop(d.top_today)).catch(() => setTop([]));
  }, []);
  const picks = top.map((t) => catalog.find((p) => p.display_name === t.product)).filter((p): p is Product => !!p && p.stock > 0);
  return (
    <div className="rounded-2xl border border-dashed border-foil-300 p-5">
      <p className="text-sm text-pine-800 dark:text-foil-200">Anything else? Ask about refills, and check the customer&apos;s allergies before payment.</p>
      {picks.length > 0 && (
        <>
          <p className="mt-4 text-xs text-pine-700/70">Selling most today</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {picks.map((p) => (
              <button key={p.id} onClick={() => onPick(p)} className="rounded-full bg-white px-3 py-1.5 text-sm text-pine-900 ring-1 ring-foil-300 hover:ring-mint-500 dark:bg-white/5 dark:text-white">
                {p.display_name}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ShortBookButton({ name, productId, onDone }: { name: string; productId?: number; onDone?: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={busy}
      icon={<BookPlus className="size-4" />}
      onClick={async () => {
        setBusy(true);
        try {
          await post("/api/short-items", productId ? { product_id: productId } : { requested_name: name });
          toast(`${name} added to the short book`);
          onDone?.();
        } catch (err) {
          toast((err as Error).message, "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      Add to short book
    </Button>
  );
}

function SubstitutesModal({ product, onClose, onPick }: { product: Product | null; onClose: () => void; onPick: (p: Product) => void }) {
  const { company } = useSession();
  const [subs, setSubs] = useState<Product[] | null>(null);
  useEffect(() => {
    setSubs(null);
    if (product) api<Product[]>(`/api/products/${product.id}/substitutes`).then(setSubs).catch(() => setSubs([]));
  }, [product]);
  const inStock = subs?.filter((s) => s.stock > 0) ?? [];
  return (
    <Modal open={!!product} onClose={onClose} title={`${product?.display_name ?? ""} is out of stock`}>
      <p className="text-sm text-pine-700/80">
        {product?.generic ? `Other brands of ${product.generic} ${product.strength} you can offer:` : "This medicine has no salt recorded, so no substitutes can be suggested."}
      </p>
      <div className="mt-4 space-y-2">
        {subs === null && product?.generic && <p className="text-sm text-pine-700/60">Looking…</p>}
        {subs !== null && inStock.length === 0 && product?.generic && <p className="text-sm text-pine-700/60">No other brand of this salt is in stock either.</p>}
        {inStock.map((s) => {
          const diff = n(s.unit_mrp) - n(product?.unit_mrp);
          return (
            <button key={s.id} onClick={() => onPick(s)} className="panel flex w-full items-center justify-between p-3 text-left hover:border-mint-500">
              <div>
                <p className="font-medium text-pine-900">{s.display_name}</p>
                <p className="text-xs text-pine-700/70">{s.manufacturer}, {s.stock_text}</p>
              </div>
              <span className={clsx("text-xs tabular-nums", diff <= 0 ? "text-mint-700" : "text-pine-700/70")}>
                {company.currency} {price(s.pack_mrp)} / {s.pack_label}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-pine-700/60">Only the pharmacist should approve a change of brand.</p>
      <div className="mt-5 flex justify-between border-t border-foil-200 pt-4">
        {product && <ShortBookButton name={product.display_name} productId={product.id} onDone={onClose} />}
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </div>
    </Modal>
  );
}

function CustomerModal({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (c: Customer) => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<Customer[]>([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ full_name: "", phone: "", allergies: "" });
  const [error, setError] = useState<string | null>(null);
  const { company } = useSession();

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => api<Customer[]>(`/api/customers${qs({ q })}`).then(setList).catch(() => setList([])), 200);
    return () => clearTimeout(t);
  }, [q, open]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      onPick(await post<Customer>("/api/customers", form));
      setCreating(false);
      setForm({ full_name: "", phone: "", allergies: "" });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={creating ? "New customer" : "Choose customer"}>
      {creating ? (
        <form onSubmit={create} className="space-y-3">
          <Field label="Name">{(id) => <Input id={id} required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />}</Field>
          <Field label="Mobile">{(id) => <Input id={id} required minLength={5} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}</Field>
          <Field label="Allergies" hint="Shown on every bill for this customer">{(id) => <Input id={id} value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} />}</Field>
          <ErrorNote message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>Back</Button>
            <Button type="submit">Add customer</Button>
          </div>
        </form>
      ) : (
        <>
          <Input autoFocus placeholder="Name or mobile number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customers" />
          <ul className="mt-3 max-h-72 divide-y divide-foil-100 overflow-y-auto">
            {list.map((c) => (
              <li key={c.id}>
                <button onClick={() => onPick(c)} className="flex w-full items-center justify-between px-1 py-2.5 text-left hover:bg-foil-50">
                  <span>
                    <span className="block text-sm font-medium text-pine-900">{c.full_name}</span>
                    <span className="block text-xs text-pine-700/70">{c.phone}{c.allergies && <span className="ml-2 text-recall-600">Allergy: {c.allergies}</span>}</span>
                  </span>
                  {n(c.balance) > 0 && <span className="text-xs text-amber-700 tabular-nums">owes {money(c.balance, company.currency)}</span>}
                </button>
              </li>
            ))}
          </ul>
          <Button className="mt-3 w-full" variant="secondary" icon={<UserPlus className="size-4" />} onClick={() => setCreating(true)}>
            New customer
          </Button>
        </>
      )}
    </Modal>
  );
}
