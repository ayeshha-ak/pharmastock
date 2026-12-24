"use client";

import clsx from "clsx";
import { FileDown, FileClock } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Badge, Button, EmptyState, ErrorNote, ExpiryStamp, Field, Input, Modal, PageHeader, Spinner, Stat, Tabs } from "@/components/ui";
import { post, useApi } from "@/lib/api";
import { fmtDate, money, n, price } from "@/lib/format";
import type { Claim, Num, RiskRow } from "@/lib/types";

const LEVEL: Record<RiskRow["level"], { label: string; tone: string; dot: string }> = {
  expired: { label: "Expired", tone: "text-recall-700", dot: "bg-recall-500" },
  return_now: { label: "Return now", tone: "text-recall-700", dot: "bg-recall-500" },
  discount: { label: "Push or discount", tone: "text-amber-800", dot: "bg-amber-450" },
  watch: { label: "Watch", tone: "text-pine-700", dot: "bg-pine-300" },
};

function ExpiryInner() {
  const params = useSearchParams();
  const [tab, setTab] = useState<"risk" | "claims" | "months">((params.get("tab") as "claims") || "risk");
  return (
    <>
      <PageHeader title="Expiry and returns" subtitle="How much of each batch will still be on the shelf when the distributor stops taking it back, at today's rate of sale." />
      <div className="mb-5">
        <Tabs value={tab} onChange={setTab} options={[{ value: "risk", label: "At risk" }, { value: "claims", label: "Return claims" }, { value: "months", label: "Expiring by month" }]} />
      </div>
      {tab === "risk" && <RiskTab onClaim={() => setTab("claims")} />}
      {tab === "claims" && <ClaimsTab />}
      {tab === "months" && <MonthsTab />}
    </>
  );
}

function RiskTab({ onClaim }: { onClaim: () => void }) {
  const { company, can } = useSession();
  const toast = useToast();
  const { data, mutate } = useApi<{ rows: RiskRow[]; totals: Record<string, Num> }>("/api/expiry/risk");
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const cur = company.currency;
  if (!data) return <Spinner />;
  const pickedRows = data.rows.filter((r) => picked[r.batch_id]);
  const suppliers = new Set(pickedRows.map((r) => r.supplier_id));
  const canClaim = pickedRows.length > 0 && suppliers.size === 1 && !suppliers.has(null);

  async function claim() {
    setBusy(true);
    try {
      const c = await post<Claim>("/api/claims", {
        supplier_id: pickedRows[0].supplier_id,
        lines: pickedRows.map((r) => ({ batch_id: r.batch_id, quantity: picked[r.batch_id] })),
      });
      toast(`Claim ${c.number} drafted for ${c.supplier}`);
      setPicked({});
      mutate();
      onClaim();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Stat label="Return to distributors now" value={money(data.totals.return_now ?? 0, cur)} tone="bad" hint="Deadline within 30 days" />
        <Stat label="Won't sell in time" value={money(data.totals.discount ?? 0, cur)} tone="warn" hint={`Deadline within ${company.near_expiry_days} days`} />
        <Stat label="Already expired" value={money(data.totals.expired ?? 0, cur)} tone="bad" hint="Return if allowed, or write off" />
      </div>
      <div className="panel overflow-x-auto">
        {data.rows.length === 0 ? (
          <EmptyState icon={<FileClock className="size-5" />} title="Nothing at risk" text="Every batch sells out before its return deadline at the current rate." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th className="w-8" />
                <th>Medicine and batch</th>
                <th>Status</th>
                <th>Return by</th>
                <th className="text-right">On shelf</th>
                <th className="text-right">Left over at deadline</th>
                <th className="text-right">Value at cost</th>
                <th>Distributor</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.batch_id}>
                  <td>
                    <input
                      type="checkbox"
                      className="accent-mint-600"
                      checked={!!picked[r.batch_id]}
                      onChange={(e) => setPicked((p) => ({ ...p, [r.batch_id]: e.target.checked ? r.at_risk : 0 }))}
                      aria-label={`Select ${r.product} ${r.batch_no}`}
                    />
                  </td>
                  <td>
                    <p className="font-medium text-pine-900 dark:text-white">{r.product}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <ExpiryStamp batch={r.batch_no} expiry={r.expiry} state={r.level === "expired" ? "expired" : "near"} />
                      {r.rack && <span className="text-xs text-pine-700/60">rack {r.rack}</span>}
                    </div>
                  </td>
                  <td>
                    <span className={clsx("flex items-center gap-2 text-sm font-medium", LEVEL[r.level].tone)}>
                      <span className={clsx("size-2 rounded-full", LEVEL[r.level].dot)} />
                      {LEVEL[r.level].label}
                    </span>
                    <span className="text-xs text-pine-700/60">{r.daily_sales ? `sells ${r.daily_sales}/day` : "not selling"}</span>
                  </td>
                  <td className="tabular-nums">
                    {fmtDate(r.deadline)}
                    <span className={clsx("block text-xs", r.days_to_deadline <= 0 ? "text-recall-600" : "text-pine-700/60")}>{r.days_to_deadline <= 0 ? "window closed" : `${r.days_to_deadline} days`}</span>
                  </td>
                  <td className="text-right tabular-nums">{r.quantity_text}</td>
                  <td className="text-right tabular-nums">
                    {picked[r.batch_id] ? (
                      <input type="number" min={1} max={r.quantity} className="input w-20 py-1 text-right" value={picked[r.batch_id]} onChange={(e) => setPicked((p) => ({ ...p, [r.batch_id]: Math.min(Number(e.target.value), r.quantity) }))} aria-label="Units to return" />
                    ) : (
                      r.at_risk_text
                    )}
                  </td>
                  <td className="text-right font-medium tabular-nums">{price(r.value)}</td>
                  <td className="text-pine-700/80">{r.supplier ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {can("owner", "pharmacist", "storekeeper") && pickedRows.length > 0 && (
        <div className="sticky bottom-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-pine-900 px-5 py-3 text-white shadow-2xl">
          <span className="text-sm">
            {pickedRows.length} batch{pickedRows.length > 1 ? "es" : ""} selected
            {suppliers.size > 1 && <span className="ml-2 text-amber-200">Pick batches from one distributor per claim.</span>}
          </span>
          <Button disabled={!canClaim} loading={busy} onClick={claim}>Draft return claim</Button>
        </div>
      )}
    </>
  );
}

function ClaimsTab() {
  const { company } = useSession();
  const toast = useToast();
  const { data, mutate } = useApi<Claim[]>("/api/claims");
  const [crediting, setCrediting] = useState<Claim | null>(null);
  const [credit, setCredit] = useState({ amount: "", credit_note_no: "" });
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  if (!data) return <Spinner />;
  const tone: Record<string, string> = {
    draft: "bg-foil-100 text-pine-700 ring-foil-300/60",
    sent: "bg-amber-50 text-amber-800 ring-amber-450/30",
    credited: "bg-mint-50 text-mint-700 ring-mint-500/20",
    rejected: "bg-recall-50 text-recall-700 ring-recall-500/20",
  };
  async function act(c: Claim, action: "send" | "reject") {
    try {
      await post(`/api/claims/${c.id}/${action}`);
      toast(action === "send" ? `${c.number} sent: stock taken out of the shop` : `${c.number} rejected: stock is back on the shelf`);
      mutate();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }
  return (
    <>
      {data.length === 0 ? (
        <div className="panel"><EmptyState icon={<FileClock className="size-5" />} title="No claims yet" text="Select batches on the At risk tab to draft a return claim." action={<Button variant="secondary" onClick={() => router.refresh()}>Refresh</Button>} /></div>
      ) : (
        <div className="space-y-4">
          {data.map((c) => (
            <section key={c.id} className="panel p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-display text-lg font-semibold text-pine-900 dark:text-white">{c.number} <span className="font-sans text-sm font-normal text-pine-700/70">to {c.supplier}</span></p>
                  <p className="text-sm text-pine-700/70">
                    {money(c.value, company.currency)} at cost
                    {c.status === "credited" && `, credited ${money(c.credited_amount, company.currency)} (note ${c.credit_note_no || "-"})`}
                    {c.sent_at && `, sent ${fmtDate(c.sent_at)}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge className={tone[c.status]}>{c.status[0].toUpperCase() + c.status.slice(1)}</Badge>
                  <a href={`/api/claims/${c.id}/pdf`} target="_blank" rel="noreferrer" className="rounded-lg p-2 text-pine-700 hover:bg-foil-100" aria-label="Claim note PDF"><FileDown className="size-4" /></a>
                  {c.status === "draft" && <Button size="sm" onClick={() => act(c, "send")}>Mark sent</Button>}
                  {c.status === "sent" && <Button size="sm" onClick={() => { setCrediting(c); setCredit({ amount: String(n(c.value)), credit_note_no: "" }); }}>Credit note received</Button>}
                  {c.status === "sent" && <Button size="sm" variant="ghost" onClick={() => act(c, "reject")}>Rejected</Button>}
                </div>
              </div>
              <ul className="mt-3 divide-y divide-foil-100 text-sm">
                {c.lines.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{l.product} <ExpiryStamp batch={l.batch_no} expiry={l.expiry} state="near" /></span>
                    <span className="text-pine-700/70 tabular-nums">{l.quantity_text}, {price(l.value)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <Modal open={!!crediting} onClose={() => setCrediting(null)} title={`Credit note for ${crediting?.number ?? ""}`}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount credited">{(id) => <Input id={id} inputMode="decimal" value={credit.amount} onChange={(e) => setCredit({ ...credit, amount: e.target.value })} />}</Field>
          <Field label="Credit note no.">{(id) => <Input id={id} value={credit.credit_note_no} onChange={(e) => setCredit({ ...credit, credit_note_no: e.target.value })} />}</Field>
        </div>
        <p className="mt-2 text-xs text-pine-700/70">The amount is taken off what you owe this distributor.</p>
        <ErrorNote message={error} />
        <div className="mt-5 flex justify-end">
          <Button
            onClick={async () => {
              setError(null);
              try {
                await post(`/api/claims/${crediting?.id}/credit`, { amount: Number(credit.amount), credit_note_no: credit.credit_note_no });
                setCrediting(null);
                toast("Credit recorded");
                mutate();
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            Save
          </Button>
        </div>
      </Modal>
    </>
  );
}

function MonthsTab() {
  const { company } = useSession();
  const { data } = useApi<{ month: string; value: Num; batches: number }[]>("/api/expiry/calendar");
  if (!data) return <Spinner />;
  const max = Math.max(...data.map((m) => n(m.value)), 1);
  return (
    <div className="panel p-5">
      <p className="text-sm text-pine-700/70">Stock value at cost by the month it expires. Tall bars soon are worth a look.</p>
      <div className="mt-6 grid h-64 grid-cols-12 items-end gap-2">
        {data.map((m, i) => (
          <div key={m.month} className="flex h-full flex-col items-center justify-end gap-2">
            <span className="text-[11px] text-pine-700/70 tabular-nums">{n(m.value) ? Math.round(n(m.value) / 1000) + "K" : ""}</span>
            <div className={clsx("w-full rounded-t-md", i < 2 ? "bg-recall-500" : i < 4 ? "bg-amber-450" : "bg-pine-300")} style={{ height: `${(n(m.value) / max) * 80}%`, minHeight: n(m.value) ? 4 : 0 }} title={`${m.batches} batches, ${money(m.value, company.currency)}`} />
            <span className="stamp text-[11px] text-pine-700/70">{m.month.slice(5)}/{m.month.slice(2, 4)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ExpiryPage() {
  return (
    <Suspense>
      <ExpiryInner />
    </Suspense>
  );
}
