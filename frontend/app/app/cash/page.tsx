"use client";

import clsx from "clsx";
import { Lock, Trash2 } from "lucide-react";
import { useState } from "react";

import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Button, ErrorNote, Field, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { del, post, useApi } from "@/lib/api";
import { METHOD_LABEL, fmtDate, fmtDateTime, money, n, price, todayIn } from "@/lib/format";
import type { Num } from "@/lib/types";

interface CashDay {
  day: string;
  opening_float: Num;
  sales_by_method: Record<string, Num>;
  cash_sales: Num;
  udhaar_collected: Num;
  cash_refunds: Num;
  cash_expenses: Num;
  supplier_cash: Num;
  expected: Num;
  closed: { expected: Num; counted: Num; difference: Num; note: string; closed_by: string | null; created_at: string; opening_float: Num } | null;
  previous_counted: Num | null;
}

const NOTES = [5000, 1000, 500, 100, 50, 20, 10];

export default function CashPage() {
  const { company, can } = useSession();
  const toast = useToast();
  const today = todayIn(company.timezone);
  const [day, setDay] = useState(today);
  const { data, mutate } = useApi<CashDay>(`/api/cash/${day}`);
  const [float, setFloat] = useState("");
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [coins, setCoins] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const cur = company.currency;

  const counted = NOTES.reduce((s, v) => s + v * n(counts[v] ?? 0), 0) + n(coins);
  const opening = n(float);
  const expected = data ? n(data.expected) + opening : 0;
  const diff = counted - expected;

  return (
    <>
      <PageHeader
        title="Cash and expenses"
        subtitle="Count the drawer at closing. Cash bills, udhaar collected, refunds and petty expenses are already added up."
        actions={<input type="date" className="input w-44" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Day" />}
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <section className="panel p-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Drawer for {fmtDate(day, { weekday: "long", day: "numeric", month: "short" })}</h2>
          {!data ? (
            <Spinner />
          ) : (
            <>
              <dl className="mt-4 space-y-2 text-sm">
                {data.closed ? (
                  <Row label="Opening float" value={price(data.closed.opening_float)} />
                ) : (
                  <div className="flex items-center justify-between">
                    <dt>Opening float</dt>
                    <dd><input className="input w-28 py-1 text-right" inputMode="decimal" placeholder="0" value={float} onChange={(e) => setFloat(e.target.value)} aria-label="Opening float" /></dd>
                  </div>
                )}
                <Row label="Cash bills" value={`+ ${price(data.cash_sales)}`} />
                <Row label="Udhaar paid in cash" value={`+ ${price(data.udhaar_collected)}`} />
                <Row label="Cash refunds" value={`- ${price(data.cash_refunds)}`} />
                <Row label="Expenses from the drawer" value={`- ${price(data.cash_expenses)}`} />
                {n(data.supplier_cash) > 0 && <Row label="Distributors paid in cash" value={`- ${price(data.supplier_cash)}`} />}
                <div className="flex justify-between border-t border-foil-200 pt-2 font-medium">
                  <dt>Should be in the drawer</dt>
                  <dd className="tabular-nums">{money(data.closed ? data.closed.expected : expected, cur, 2)}</dd>
                </div>
              </dl>
              <div className="mt-5 rounded-xl bg-foil-50 p-3 text-xs text-pine-700/80 dark:bg-white/5">
                Not in the drawer:{" "}
                {Object.entries(data.sales_by_method).filter(([m]) => m !== "cash").map(([m, v]) => `${METHOD_LABEL[m]} ${price(v)}`).join(", ") || "nothing"}
              </div>

              {data.closed ? (
                <div className="mt-5 rounded-xl border border-foil-200 p-4">
                  <p className="flex items-center gap-2 font-medium text-pine-900"><Lock className="size-4" /> Closed by {data.closed.closed_by}, {fmtDateTime(data.closed.created_at, company.timezone)}</p>
                  <p className="mt-2 text-sm">Counted {money(data.closed.counted, cur, 2)}, <span className={clsx("font-medium", n(data.closed.difference) < 0 ? "text-recall-600" : n(data.closed.difference) > 0 ? "text-amber-700" : "text-mint-700")}>{n(data.closed.difference) === 0 ? "exact" : `${n(data.closed.difference) > 0 ? "over" : "short"} by ${price(Math.abs(n(data.closed.difference)))}`}</span></p>
                  {data.closed.note && <p className="mt-1 text-sm text-pine-700/70">{data.closed.note}</p>}
                </div>
              ) : (
                <div className="mt-5">
                  <p className="text-sm font-medium text-pine-900">Count the notes</p>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {NOTES.map((v) => (
                      <label key={v} className="text-xs text-pine-700/70">
                        {v.toLocaleString()}
                        <input className="input mt-1 py-1 text-right tabular-nums" inputMode="numeric" placeholder="0" value={counts[v] ?? ""} onChange={(e) => setCounts({ ...counts, [v]: e.target.value.replace(/\D/g, "") })} aria-label={`${v} notes`} />
                      </label>
                    ))}
                    <label className="text-xs text-pine-700/70">
                      Coins
                      <input className="input mt-1 py-1 text-right tabular-nums" inputMode="decimal" placeholder="0" value={coins} onChange={(e) => setCoins(e.target.value)} aria-label="Coins" />
                    </label>
                  </div>
                  <div className="mt-4 flex items-baseline justify-between">
                    <span className="text-sm">Counted</span>
                    <span className="font-display text-2xl font-semibold tabular-nums">{money(counted, cur)}</span>
                  </div>
                  {counted > 0 && (
                    <p className={clsx("text-right text-sm", Math.abs(diff) < 1 ? "text-mint-700" : diff < 0 ? "text-recall-600" : "text-amber-700")}>
                      {Math.abs(diff) < 1 ? "Matches" : `${diff < 0 ? "Short" : "Over"} by ${price(Math.abs(diff))}`}
                    </p>
                  )}
                  <Input className="mt-3" placeholder="Note, e.g. gave change from own pocket" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
                  <ErrorNote message={error} />
                  <Button
                    className="mt-3 w-full"
                    disabled={counted <= 0}
                    onClick={async () => {
                      setError(null);
                      try {
                        await post(`/api/cash/${day}/close`, { opening_float: opening, counted, note });
                        toast("Day closed");
                        mutate();
                      } catch (err) {
                        setError((err as Error).message);
                      }
                    }}
                  >
                    Close the day
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
        <Expenses day={day} canSeeAll={can("owner", "pharmacist")} onChange={() => mutate()} />
      </div>
      {can("owner", "pharmacist") && <History />}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-pine-800/90 dark:text-foil-300">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function Expenses({ day, canSeeAll, onChange }: { day: string; canSeeAll: boolean; onChange: () => void }) {
  const { company, can } = useSession();
  const toast = useToast();
  const { data, mutate } = useApi<{ categories: string[]; expenses: { id: number; category: string; description: string; amount: Num; paid_from_cash: boolean; spent_on: string }[] }>(canSeeAll ? "/api/expenses" : null);
  const [f, setF] = useState({ category: "Tea and food", description: "", amount: "", paid_from_cash: true });
  const total = data?.expenses.reduce((s, e) => s + n(e.amount), 0) ?? 0;
  const categories = data?.categories ?? ["Rent", "Electricity", "Salaries", "Transport", "Packaging", "Repairs", "Tea and food", "Other"];
  return (
    <section className="panel p-5">
      <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Expenses</h2>
      <form
        className="mt-3 grid gap-2 sm:grid-cols-[9rem_1fr_7rem_auto] sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await post("/api/expenses", { ...f, amount: Number(f.amount), spent_on: day });
            toast("Expense recorded");
            setF({ ...f, description: "", amount: "" });
            mutate();
            onChange();
          } catch (err) {
            toast((err as Error).message, "error");
          }
        }}
      >
        <Field label="Type">{(id) => <Select id={id} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{categories.map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
        <Field label="What for">{(id) => <Input id={id} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />}</Field>
        <Field label="Amount">{(id) => <Input id={id} required inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />}</Field>
        <Button type="submit">Add</Button>
        <label className="flex items-center gap-2 text-xs text-pine-700/80 sm:col-span-4">
          <input type="checkbox" className="accent-mint-600" checked={f.paid_from_cash} onChange={(e) => setF({ ...f, paid_from_cash: e.target.checked })} /> Paid from the counter drawer
        </label>
      </form>
      {canSeeAll && (
        <>
          <p className="mt-5 text-sm text-pine-700/70">This month: {money(total, company.currency)}</p>
          <ul className="mt-2 max-h-80 divide-y divide-foil-100 overflow-y-auto text-sm">
            {data?.expenses.map((e) => (
              <li key={e.id} className="flex items-center gap-3 py-2">
                <span className="w-16 text-xs text-pine-700/60">{fmtDate(e.spent_on, { day: "numeric", month: "short" })}</span>
                <span className="flex-1 truncate">{e.category}{e.description && <span className="text-pine-700/60">, {e.description}</span>}</span>
                <span className="tabular-nums">{price(e.amount)}</span>
                {can("owner") && (
                  <button onClick={async () => { try { await del(`/api/expenses/${e.id}`); mutate(); onChange(); } catch (err) { toast((err as Error).message, "error"); } }} className="text-foil-400 hover:text-recall-600" aria-label="Delete expense">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function History() {
  const { company } = useSession();
  const { data } = useApi<{ day: string; expected: Num; counted: Num; difference: Num; closed_by: string | null; note: string }[]>("/api/cash-history");
  if (!data?.length) return null;
  const totalDiff = data.reduce((s, d) => s + n(d.difference), 0);
  return (
    <section className="panel mt-6 overflow-x-auto">
      <div className="flex items-baseline justify-between px-5 pt-5">
        <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Past closings</h2>
        <span className={clsx("text-sm tabular-nums", totalDiff < 0 ? "text-recall-600" : "text-pine-700/70")}>Net {money(totalDiff, company.currency)} over {data.length} days</span>
      </div>
      <table className="table mt-3">
        <thead><tr><th>Day</th><th>Closed by</th><th className="text-right">Expected</th><th className="text-right">Counted</th><th className="text-right">Difference</th><th>Note</th></tr></thead>
        <tbody>
          {data.slice(0, 31).map((d) => (
            <tr key={d.day}>
              <td>{fmtDate(d.day, { weekday: "short", day: "numeric", month: "short" })}</td>
              <td className="text-pine-700/70">{d.closed_by}</td>
              <td className="text-right tabular-nums">{price(d.expected)}</td>
              <td className="text-right tabular-nums">{price(d.counted)}</td>
              <td className={clsx("text-right tabular-nums", n(d.difference) < 0 ? "text-recall-600" : n(d.difference) > 0 ? "text-amber-700" : "text-foil-400")}>{price(d.difference)}</td>
              <td className="text-pine-700/70">{d.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
