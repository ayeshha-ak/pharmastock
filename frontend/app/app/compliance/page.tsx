"use client";

import clsx from "clsx";
import { FileDown, Thermometer } from "lucide-react";
import { useState } from "react";

import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Button, EmptyState, Input, PageHeader, Spinner } from "@/components/ui";
import { addDays, fmtDateTime, n, todayIn } from "@/lib/format";
import { post, qs, useApi } from "@/lib/api";
import type { Num } from "@/lib/types";

interface Reading {
  id: number;
  temperature: Num;
  note: string;
  created_at: string;
  by: string | null;
  in_range: boolean;
}

interface Register {
  start: string;
  end: string;
  products: {
    product_id: number;
    product: string;
    unit_label: string;
    balance: number;
    entries: { at: string; kind: string; batch_no: string | null; in: number; out: number; balance: number; patient: string; doctor: string; prescription: string; bill: string; by: string; note: string }[];
  }[];
}

export default function CompliancePage() {
  const { can } = useSession();
  return (
    <>
      <PageHeader title="Register and fridge" subtitle="Records an inspector asks for: controlled medicines with prescriptions, and fridge temperatures for cold-chain stock." />
      <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
        <Fridge />
        {can("owner", "pharmacist") ? <ControlledRegister /> : <div className="panel p-6 text-sm text-pine-700/70">The controlled medicines register is kept by the pharmacist.</div>}
      </div>
    </>
  );
}

function Fridge() {
  const { company } = useSession();
  const toast = useToast();
  const { data, mutate } = useApi<Reading[]>("/api/temps");
  const [temp, setTemp] = useState("");
  const [note, setNote] = useState("");
  const min = n(company.fridge_min_c);
  const max = n(company.fridge_max_c);
  const recent = data?.slice(0, 28).reverse() ?? [];
  return (
    <section className="panel p-5">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-pine-900 dark:text-white"><Thermometer className="size-5 text-sky-600" /> Fridge</h2>
      <p className="text-sm text-pine-700/70">Safe range {min} to {max} °C. Log it morning and evening.</p>
      <form
        className="mt-4 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await post<{ in_range: boolean }>("/api/temps", { temperature: Number(temp), note });
          toast(r.in_range ? "Reading saved" : "Out of range: check the fridge and move stock if needed", r.in_range ? "success" : "error");
          setTemp("");
          setNote("");
          mutate();
        }}
      >
        <Input className="w-24" inputMode="decimal" placeholder="°C" value={temp} onChange={(e) => setTemp(e.target.value)} aria-label="Temperature in Celsius" required />
        <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
        <Button type="submit">Log</Button>
      </form>
      {recent.length > 1 && (
        <svg viewBox={`0 0 ${recent.length * 10} 60`} className="mt-5 h-20 w-full" preserveAspectRatio="none" aria-label="Recent readings">
          <rect x="0" y={60 - (max / 12) * 60} width={recent.length * 10} height={((max - min) / 12) * 60} fill="rgba(47,181,141,0.12)" />
          <polyline fill="none" stroke="#0e3b34" strokeWidth="1.5" points={recent.map((r, i) => `${i * 10 + 5},${60 - (Math.min(n(r.temperature), 12) / 12) * 60}`).join(" ")} />
          {recent.map((r, i) => !r.in_range && <circle key={r.id} cx={i * 10 + 5} cy={60 - (Math.min(n(r.temperature), 12) / 12) * 60} r="2.5" fill="#c2382e" />)}
        </svg>
      )}
      <ul className="mt-3 max-h-96 divide-y divide-foil-100 overflow-y-auto text-sm">
        {!data ? <Spinner /> : data.length === 0 ? <EmptyState icon={<Thermometer className="size-5" />} title="No readings yet" /> : null}
        {data?.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 py-2">
            <span className="text-pine-700/70">{fmtDateTime(r.created_at, company.timezone)}<span className="block text-xs">{r.by}{r.note && `, ${r.note}`}</span></span>
            <span className={clsx("font-medium tabular-nums", r.in_range ? "text-pine-900" : "text-recall-600")}>{n(r.temperature).toFixed(1)} °C</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ControlledRegister() {
  const { company } = useSession();
  const today = todayIn(company.timezone);
  const [range, setRange] = useState({ start: addDays(today, -30), end: today });
  const { data } = useApi<Register>(`/api/controlled-register${qs(range)}`);
  return (
    <section className="panel p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Controlled medicines register</h2>
          <p className="text-sm text-pine-700/70">Built from the stock ledger, so it can't drift from the shelf.</p>
        </div>
        <div className="flex items-center gap-2">
          <input type="date" className="input w-40" value={range.start} onChange={(e) => setRange({ ...range, start: e.target.value })} aria-label="From" />
          <input type="date" className="input w-40" value={range.end} max={today} onChange={(e) => setRange({ ...range, end: e.target.value })} aria-label="To" />
          <a href={`/api/controlled-register.pdf${qs(range)}`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm text-pine-800 ring-1 ring-foil-300 hover:bg-foil-50">
            <FileDown className="size-4" /> PDF
          </a>
        </div>
      </div>
      {!data ? (
        <Spinner />
      ) : data.products.length === 0 ? (
        <p className="mt-6 text-sm text-pine-700/70">No medicine is marked as controlled.</p>
      ) : (
        <div className="mt-4 space-y-6">
          {data.products.map((p) => (
            <div key={p.product_id} className="overflow-x-auto">
              <p className="font-medium text-pine-900 dark:text-white">{p.product} <span className="text-sm font-normal text-pine-700/70">balance {p.balance} {p.unit_label}s</span></p>
              {p.entries.length === 0 ? (
                <p className="text-sm text-pine-700/60">No movements in this period.</p>
              ) : (
                <table className="table mt-2">
                  <thead><tr><th>When</th><th>Entry</th><th className="text-right">In</th><th className="text-right">Out</th><th className="text-right">Balance</th><th>Patient</th><th>Doctor and Rx</th><th>By</th></tr></thead>
                  <tbody>
                    {p.entries.map((e, i) => (
                      <tr key={i}>
                        <td className="text-pine-700/70 tabular-nums">{fmtDateTime(e.at, company.timezone)}</td>
                        <td>{e.bill || e.kind.replace("_", " ")}<span className="stamp block text-[11px] text-pine-700/60">{e.batch_no}</span></td>
                        <td className="text-right text-mint-700 tabular-nums">{e.in || ""}</td>
                        <td className="text-right text-recall-600 tabular-nums">{e.out || ""}</td>
                        <td className="text-right tabular-nums">{e.balance}</td>
                        <td>{e.patient}</td>
                        <td className="text-pine-700/80">{e.doctor} {e.prescription && <span className="stamp text-[11px]">{e.prescription}</span>}</td>
                        <td className="text-pine-700/70">{e.by}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
