"use client";

import clsx from "clsx";
import { ArrowUpRight, PackageOpen, ScanLine } from "lucide-react";
import Link from "next/link";

import { BarsChart, TrendChart } from "@/components/charts";
import { useSession } from "@/components/session";
import { PageHeader, Skeleton, Stat } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDate, fmtDateTime, money, n } from "@/lib/format";
import type { Num } from "@/lib/types";

interface Dash {
  today: { total: Num; bills: number; profit?: Num; discount: Num; average: Num };
  yesterday: { total: Num; bills: number; profit?: Num };
  hourly: { hour: number; total: Num }[];
  trend: { day: string; total: Num }[];
  top_today: { product: string; units: number; total: Num }[];
  alerts: {
    out_of_stock: number;
    out_of_stock_items: string[];
    low_stock: number;
    return_now_count: number;
    return_now_value: Num | null;
    expired_count: number;
    expired_value: Num | null;
    short_open: number;
    refills_due: number;
    fridge_needed: boolean;
    fridge_logged_today: boolean;
    fridge_last: { temperature: Num; at: string; in_range: boolean } | null;
    offline_review: number;
    supplier_dues_7d: Num | null;
    claims_pending_value: Num | null;
  };
}

type Alert = { tone: "bad" | "warn" | "info"; title: string; text: string; href: string; action: string };

export default function Dashboard() {
  const { user, company, can } = useSession();
  const { data } = useApi<Dash>("/api/dashboard", { refreshInterval: 60_000 });
  const cur = company.currency;

  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
        <Skeleton className="h-72" />
      </div>
    );
  }
  const a = data.alerts;
  const alerts: Alert[] = [];
  if (a.offline_review && can("owner", "pharmacist"))
    alerts.push({ tone: "bad", title: `${a.offline_review} offline bill line${a.offline_review > 1 ? "s" : ""} sold stock the system didn't have`, text: "Count the shelf, correct it, then mark the line checked.", href: "/app/sales?review=1", action: "Check" });
  if (a.return_now_count)
    alerts.push({ tone: "bad", title: `Return ${a.return_now_count} batch${a.return_now_count > 1 ? "es" : ""} to distributors this month`, text: a.return_now_value !== null ? `${money(a.return_now_value, cur)} at cost will be lost after the deadline.` : "The distributor's return window is closing.", href: "/app/expiry", action: "Build claim" });
  if (a.expired_count)
    alerts.push({ tone: "bad", title: `${a.expired_count} expired batch${a.expired_count > 1 ? "es" : ""} still on the shelf`, text: "The counter won't sell them. Return or write them off.", href: "/app/expiry", action: "Review" });
  if (a.fridge_needed && !a.fridge_logged_today)
    alerts.push({ tone: "warn", title: "No fridge reading today", text: a.fridge_last ? `Last: ${n(a.fridge_last.temperature)} °C, ${fmtDateTime(a.fridge_last.at, company.timezone)}` : "Insulin and vaccines need 2 to 8 °C.", href: "/app/compliance", action: "Log reading" });
  if (a.out_of_stock)
    alerts.push({ tone: "warn", title: `${a.out_of_stock} selling item${a.out_of_stock > 1 ? "s are" : " is"} out of stock`, text: a.out_of_stock_items.join(", "), href: can("owner", "pharmacist", "storekeeper") ? "/app/orders" : "/app/products?filter=out", action: "Order" });
  if (a.short_open)
    alerts.push({ tone: "info", title: `${a.short_open} request${a.short_open > 1 ? "s" : ""} on the short book`, text: "Medicines customers asked for that we didn't have.", href: "/app/short-book", action: "Open" });
  if (a.refills_due && can("owner", "pharmacist", "cashier"))
    alerts.push({ tone: "info", title: `${a.refills_due} regular customer${a.refills_due > 1 ? "s" : ""} due for a refill`, text: "Call them before they buy elsewhere.", href: "/app/customers?tab=refills", action: "Call list" });
  if (a.supplier_dues_7d !== null && n(a.supplier_dues_7d) > 0)
    alerts.push({ tone: "info", title: `${money(a.supplier_dues_7d, cur)} due to distributors this week`, text: "Pay on time to keep credit terms and bonus schemes.", href: "/app/suppliers", action: "See bills" });
  if (a.claims_pending_value !== null && n(a.claims_pending_value) > 0)
    alerts.push({ tone: "info", title: `${money(a.claims_pending_value, cur)} in claims waiting for credit notes`, text: "Stock sent back to distributors.", href: "/app/expiry?tab=claims", action: "Follow up" });

  const diff = n(data.today.total) - n(data.yesterday.total);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHeader
        title={`${greeting}, ${user.full_name.split(" ")[0]}`}
        subtitle={fmtDate(new Date().toISOString(), { weekday: "long", day: "numeric", month: "long" })}
        actions={
          <>
            {can("owner", "pharmacist", "cashier") && (
              <Link href="/app/counter" className="inline-flex h-10 items-center gap-2 rounded-lg bg-mint-600 px-4 text-sm font-medium text-white hover:bg-mint-700">
                <ScanLine className="size-4" /> New bill
              </Link>
            )}
            {can("owner", "pharmacist", "storekeeper") && (
              <Link href="/app/purchases/new" className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-sm font-medium text-pine-900 ring-1 ring-foil-300 hover:bg-foil-50">
                <PackageOpen className="size-4" /> Receive delivery
              </Link>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Sales today" value={money(data.today.total, cur)} tone="good" hint={<span className={diff >= 0 ? "text-mint-700" : "text-recall-600"}>{diff >= 0 ? "+" : "-"}{money(Math.abs(diff), cur)} against yesterday</span>} />
        <Stat label="Bills" value={data.today.bills} hint={`Average bill ${money(data.today.average, cur)}`} />
        {data.today.profit !== undefined ? (
          <Stat label="Gross profit today" value={money(data.today.profit, cur)} hint={n(data.today.total) ? `${Math.round((n(data.today.profit) / n(data.today.total)) * 100)}% margin` : "No sales yet"} />
        ) : (
          <Stat label="Low on stock" value={a.low_stock} hint="Selling items with under 5 days left" tone="warn" />
        )}
        <Stat label="Discount given" value={money(data.today.discount, cur)} tone={n(data.today.discount) > 0 ? "warn" : "plain"} hint="Every discount is in the audit log" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <section className="panel" aria-labelledby="attention">
          <div className="flex items-center justify-between px-5 pt-5">
            <h2 id="attention" className="font-display text-lg font-semibold text-pine-900 dark:text-white">Needs attention</h2>
            <span className="text-xs text-pine-700/60">{alerts.length ? `${alerts.length} item${alerts.length > 1 ? "s" : ""}` : "All clear"}</span>
          </div>
          {alerts.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-pine-700/70">Nothing is waiting on you. Stock, expiry and the fridge look fine.</p>
          ) : (
            <ul className="mt-3 divide-y divide-foil-100 dark:divide-white/5">
              {alerts.map((al) => (
                <li key={al.title}>
                  <Link href={al.href} className="group flex items-start gap-4 px-5 py-3.5 hover:bg-foil-50 dark:hover:bg-white/[0.03]">
                    <span className={clsx("mt-1.5 size-2.5 shrink-0 rounded-full", al.tone === "bad" ? "bg-recall-500" : al.tone === "warn" ? "bg-amber-450" : "bg-pine-300")} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-pine-900 dark:text-white">{al.title}</p>
                      <p className="truncate text-xs text-pine-700/70">{al.text}</p>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-mint-700 group-hover:underline">
                      {al.action}
                      <ArrowUpRight className="size-3.5" aria-hidden />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel p-5" aria-labelledby="hours">
          <h2 id="hours" className="font-display text-lg font-semibold text-pine-900 dark:text-white">Sales by hour today</h2>
          <BarsChart
            data={data.hourly.filter((h) => h.hour >= 8).map((h) => ({ label: `${h.hour}:00`, total: h.total }))}
            dataKey="total"
            name="Sales"
            currency={cur}
            highlight={new Date().getHours() - 8}
          />
          <h3 className="mt-5 text-sm font-medium text-pine-900 dark:text-white">Selling most today</h3>
          {data.top_today.length === 0 ? (
            <p className="mt-2 text-sm text-pine-700/70">No bills yet today.</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-sm">
              {data.top_today.map((t) => (
                <li key={t.product} className="flex justify-between gap-3">
                  <span className="truncate">{t.product}</span>
                  <span className="shrink-0 text-pine-700/70 tabular-nums">{money(t.total, cur)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel mt-6 p-5" aria-labelledby="trend">
        <div className="flex items-baseline justify-between">
          <h2 id="trend" className="font-display text-lg font-semibold text-pine-900 dark:text-white">Last 14 days</h2>
          <span className="text-sm text-pine-700/70 tabular-nums">{money(data.trend.reduce((s, d) => s + n(d.total), 0), cur)}</span>
        </div>
        <TrendChart data={data.trend.map((d) => ({ label: fmtDate(d.day, { day: "numeric", month: "short" }), total: d.total }))} keys={[{ key: "total", name: "Sales" }]} currency={cur} />
      </section>
    </>
  );
}
