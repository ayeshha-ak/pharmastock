"use client";

import { useState } from "react";

import { BarsChart, Donut, RankBars, TrendChart } from "@/components/charts";
import { useSession } from "@/components/session";
import { PageHeader, Spinner, Stat, Tabs } from "@/components/ui";
import { useApi } from "@/lib/api";
import { METHOD_LABEL, fmtDate, money, n, price } from "@/lib/format";
import type { Num } from "@/lib/types";

interface Report {
  range: { start: string; end: string; days: number };
  summary: { sales: Num; bills: number; average_bill: Num; gross_profit: Num; margin_percent: Num; discount: Num; returns: Num; expenses: Num; net_profit: Num; prescription_bills: number };
  by_day: { day: string; total: Num; profit: Num; bills: number }[];
  by_method: { method: string; total: Num }[];
  by_cashier: { name: string; total: Num; bills: number; discount: Num }[];
  by_hour: { hour: number; total: Num }[];
  top_products: { product_id: number; product: string; units: number; total: Num; profit: Num }[];
  top_profit: { product_id: number; product: string; profit: Num; margin: Num }[];
  by_category: { name: string; total: Num; profit: Num }[];
  by_manufacturer: { name: string; total: Num; profit: Num }[];
  expenses: { category: string; amount: Num }[];
  stock_losses: Record<string, Num>;
  valuation: { cost: Num; mrp: Num; batches: number; potential_margin: Num };
}

interface Dead {
  product_id: number;
  product: string;
  rack: string;
  quantity_text: string;
  value: Num;
  last_sold: string | null;
}

export default function ReportsPage() {
  const { company } = useSession();
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const { data: r } = useApi<Report>(`/api/reports?days=${days}`);
  const { data: dead } = useApi<Dead[]>("/api/reports/dead-stock");
  const cur = company.currency;
  if (!r) return <Spinner />;
  const s = r.summary;
  const losses: number = Object.values(r.stock_losses).reduce((a: number, v) => a + n(v), 0);
  const busiest = r.by_hour.reduce((best, h) => (n(h.total) > n(best.total) ? h : best), r.by_hour[0]);

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle={`${fmtDate(r.range.start)} to ${fmtDate(r.range.end)}`}
        actions={<Tabs value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Sales" value={money(s.sales, cur)} tone="good" hint={`${s.bills} bills, average ${money(s.average_bill, cur)}`} />
        <Stat label="Gross profit" value={money(s.gross_profit, cur)} hint={`${n(s.margin_percent).toFixed(1)}% margin after ${money(s.discount, cur)} discounts`} />
        <Stat label="Net profit" value={money(s.net_profit, cur)} tone={n(s.net_profit) >= 0 ? "good" : "bad"} hint={`After ${money(s.expenses, cur)} expenses`} />
        <Stat label="Stock lost" value={money(Math.abs(losses), cur)} tone={losses < 0 ? "bad" : "plain"} hint="Write-offs, count differences and adjustments" />
      </div>

      <section className="panel mt-6 p-5">
        <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Sales and profit by day</h2>
        <TrendChart
          data={r.by_day.map((d) => ({ label: fmtDate(d.day, { day: "numeric", month: "short" }), total: d.total, profit: d.profit }))}
          keys={[{ key: "total", name: "Sales" }, { key: "profit", name: "Profit", color: "#d99a06" }]}
          currency={cur}
          height={260}
        />
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className="panel p-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">How customers pay</h2>
          <div className="mt-4"><Donut data={r.by_method.map((m) => ({ name: METHOD_LABEL[m.method] ?? m.method, value: n(m.total) }))} currency={cur} /></div>
        </section>
        <section className="panel p-5 lg:col-span-2">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Busiest hours</h2>
          <p className="text-sm text-pine-700/70">Most sales at {busiest.hour}:00. Plan staff around it.</p>
          <BarsChart data={r.by_hour.filter((h) => h.hour >= 8).map((h) => ({ label: `${h.hour}:00`, total: h.total }))} dataKey="total" name="Sales" currency={cur} highlight={busiest.hour - 8} />
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="panel p-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Best sellers</h2>
          <div className="mt-4"><RankBars rows={r.top_products.slice(0, 10)} currency={cur} /></div>
        </section>
        <section className="panel p-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Earn the most</h2>
          <ul className="mt-4 divide-y divide-foil-100 text-sm">
            {r.top_profit.map((p) => (
              <li key={p.product_id} className="flex justify-between gap-3 py-2">
                <span className="truncate">{p.product}</span>
                <span className="shrink-0 tabular-nums">{money(p.profit, cur)} <span className="text-pine-700/60">{n(p.margin).toFixed(0)}%</span></span>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel p-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">By medicine group</h2>
          <div className="mt-4"><RankBars rows={r.by_category.slice(0, 8)} currency={cur} /></div>
        </section>
        <section className="panel p-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">By manufacturer</h2>
          <table className="table mt-2">
            <thead><tr><th>Company</th><th className="text-right">Sales</th><th className="text-right">Margin</th></tr></thead>
            <tbody>
              {r.by_manufacturer.map((m) => (
                <tr key={m.name}><td>{m.name}</td><td className="text-right tabular-nums">{price(m.total)}</td><td className="text-right text-pine-700/70 tabular-nums">{n(m.total) ? ((n(m.profit) / n(m.total)) * 100).toFixed(1) : 0}%</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className="panel p-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Who sold what</h2>
          <table className="table mt-2">
            <thead><tr><th>Staff</th><th className="text-right">Bills</th><th className="text-right">Sales</th><th className="text-right">Discount</th></tr></thead>
            <tbody>
              {r.by_cashier.map((c) => (
                <tr key={c.name}><td>{c.name}</td><td className="text-right tabular-nums">{c.bills}</td><td className="text-right tabular-nums">{price(c.total)}</td><td className="text-right text-pine-700/70 tabular-nums">{price(c.discount)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-pine-700/60">{s.prescription_bills} bills had a prescription. {money(s.returns, cur)} refunded.</p>
        </section>
        <section className="panel p-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Expenses</h2>
          <ul className="mt-3 space-y-1.5 text-sm">
            {r.expenses.map((e) => <li key={e.category} className="flex justify-between"><span>{e.category}</span><span className="tabular-nums">{price(e.amount)}</span></li>)}
            {r.expenses.length === 0 && <li className="text-pine-700/60">None recorded.</li>}
          </ul>
        </section>
        <section className="panel p-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Stock on the shelf</h2>
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex justify-between"><dt>At cost</dt><dd className="tabular-nums">{money(r.valuation.cost, cur)}</dd></div>
            <div className="flex justify-between"><dt>At printed prices</dt><dd className="tabular-nums">{money(r.valuation.mrp, cur)}</dd></div>
            <div className="flex justify-between font-medium"><dt>Profit waiting on the shelf</dt><dd className="tabular-nums">{money(r.valuation.potential_margin, cur)}</dd></div>
            <div className="flex justify-between text-pine-700/70"><dt>Batches</dt><dd>{r.valuation.batches}</dd></div>
          </dl>
        </section>
      </div>

      <section className="panel mt-6 overflow-x-auto">
        <div className="px-5 pt-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Not selling</h2>
          <p className="text-sm text-pine-700/70">In stock for more than {company.dead_stock_days} days without a single sale: money sitting on the shelf. Return, swap or stop ordering.</p>
        </div>
        {!dead?.length ? (
          <p className="px-5 py-6 text-sm text-pine-700/60">Everything in stock has sold recently.</p>
        ) : (
          <table className="table mt-3">
            <thead><tr><th>Medicine</th><th>Rack</th><th className="text-right">On shelf</th><th>Last sold</th><th className="text-right">Value at cost</th></tr></thead>
            <tbody>
              {dead.map((d) => (
                <tr key={d.product_id}><td className="font-medium">{d.product}</td><td>{d.rack}</td><td className="text-right tabular-nums">{d.quantity_text}</td><td className="text-pine-700/70">{d.last_sold ? fmtDate(d.last_sold) : "never"}</td><td className="text-right tabular-nums">{price(d.value)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
