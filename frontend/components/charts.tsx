"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { compact, money, n } from "@/lib/format";

const AXIS = { fontSize: 11, fill: "#7c8d89" };
export const SERIES = ["#12866b", "#0e3b34", "#d99a06", "#7db7a9", "#c2382e", "#9aa8a4"];

function TipBox({ active, payload, label, currency }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; currency: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg bg-pine-900 px-3 py-2 text-xs text-white shadow-lg">
      {label && <p className="mb-1 text-pine-200">{label}</p>}
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 tabular-nums">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          {p.name}: {money(p.value, currency)}
        </p>
      ))}
    </div>
  );
}

export function TrendChart({
  data,
  keys,
  currency,
  height = 240,
}: {
  data: Record<string, string | number>[];
  keys: { key: string; name: string; color?: string }[];
  currency: string;
  height?: number;
}) {
  const rows = data.map((d) => ({ ...d, ...Object.fromEntries(keys.map((k) => [k.key, n(d[k.key] as string)])) }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          {keys.map((k, i) => (
            <linearGradient key={k.key} id={`g-${k.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={k.color ?? SERIES[i]} stopOpacity={0.25} />
              <stop offset="100%" stopColor={k.color ?? SERIES[i]} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid stroke="#dfe6e4" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => compact(v, "")} />
        <Tooltip content={<TipBox currency={currency} />} />
        {keys.map((k, i) => (
          <Area
            key={k.key}
            isAnimationActive={false}
            type="monotone"
            dataKey={k.key}
            name={k.name}
            stroke={k.color ?? SERIES[i]}
            strokeWidth={2}
            fill={`url(#g-${k.key})`}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function BarsChart({
  data,
  dataKey,
  name,
  currency,
  height = 200,
  highlight,
}: {
  data: Record<string, string | number>[];
  dataKey: string;
  name: string;
  currency: string;
  height?: number;
  highlight?: number;
}) {
  const rows = data.map((d) => ({ ...d, [dataKey]: n(d[dataKey] as string) }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="#dfe6e4" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={2} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} tickFormatter={(v) => compact(v, "")} />
        <Tooltip content={<TipBox currency={currency} />} cursor={{ fill: "rgba(14,59,52,0.05)" }} />
        <Bar isAnimationActive={false} dataKey={dataKey} name={name} radius={[4, 4, 0, 0]}>
          {rows.map((_, i) => (
            <Cell key={i} fill={i === highlight ? "#12866b" : "#aed4ca"} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data, currency }: { data: { name: string; value: number }[]; currency: string }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  return (
    <div className="flex items-center gap-5">
      <div className="size-36 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie isAnimationActive={false} data={data} dataKey="value" innerRadius="62%" outerRadius="100%" paddingAngle={2} stroke="none">
              {data.map((_, i) => (
                <Cell key={i} fill={SERIES[i % SERIES.length]} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="min-w-0 flex-1 space-y-2 text-sm">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: SERIES[i % SERIES.length] }} />
            <span className="truncate">{d.name}</span>
            <span className="ml-auto text-pine-700/70 tabular-nums">{Math.round((d.value / total) * 100)}%</span>
          </li>
        ))}
        <li className="pt-1 text-xs text-pine-700/60">{money(total, currency)} in total</li>
      </ul>
    </div>
  );
}

/** Horizontal bars as plain HTML: easier to read than a chart for ranked lists. */
export function RankBars({ rows, currency, valueKey = "total" }: { rows: Record<string, string | number>[]; currency: string; valueKey?: string }) {
  const max = Math.max(...rows.map((r) => n(r[valueKey] as string)), 1);
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={String(r.name ?? r.product)}>
          <div className="flex justify-between gap-3 text-sm">
            <span className="truncate text-pine-900 dark:text-foil-100">{String(r.name ?? r.product)}</span>
            <span className="shrink-0 text-pine-700/80 tabular-nums">{money(r[valueKey] as string, currency)}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-foil-100 dark:bg-white/10">
            <div className="h-full rounded-full bg-mint-500" style={{ width: `${(n(r[valueKey] as string) / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
