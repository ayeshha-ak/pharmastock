"use client";

import { ClipboardCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Badge, Button, EmptyState, ErrorNote, ExpiryStamp, Modal, PageHeader, Select, Spinner } from "@/components/ui";
import { post, put, useApi } from "@/lib/api";
import { fmtDateTime, money, n } from "@/lib/format";
import type { CountSheet } from "@/lib/types";

export default function CountsPage() {
  const { company } = useSession();
  const toast = useToast();
  const { data, mutate } = useApi<CountSheet[]>("/api/counts");
  const { data: racks } = useApi<{ rack: string; products: number }[]>("/api/racks");
  const [rack, setRack] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  async function start() {
    try {
      const c = await post<CountSheet>("/api/counts", { rack });
      mutate();
      setOpen(c.id);
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  return (
    <>
      <PageHeader title="Stock counts" subtitle="Count one rack at a time instead of closing the shop for a full stock-take. The counter sees the shelf, not the system's number." />
      <div className="panel mb-6 flex flex-wrap items-end gap-3 p-5">
        <div className="w-56">
          <label className="label" htmlFor="rack">Rack to count</label>
          <Select id="rack" value={rack} onChange={(e) => setRack(e.target.value)}>
            <option value="">Choose a rack</option>
            {racks?.map((r) => <option key={r.rack} value={r.rack}>Rack {r.rack} ({r.products} medicines)</option>)}
          </Select>
        </div>
        <Button disabled={!rack} onClick={start}>Start count</Button>
      </div>
      <div className="panel">
        {!data ? (
          <Spinner />
        ) : data.length === 0 ? (
          <EmptyState icon={<ClipboardCheck className="size-5" />} title="No counts yet" text="Start with the rack that sells most, or the one with the costliest stock." />
        ) : (
          <ul className="divide-y divide-foil-100">
            {data.map((c) => (
              <li key={c.id}>
                <button onClick={() => setOpen(c.id)} className="flex w-full items-center justify-between px-5 py-3.5 text-left hover:bg-foil-50">
                  <span>
                    <span className="font-medium text-pine-900">{c.title}</span>
                    <span className="block text-xs text-pine-700/70">Started {fmtDateTime(c.created_at, company.timezone)}{c.posted_at && `, posted ${fmtDateTime(c.posted_at, company.timezone)}`}</span>
                  </span>
                  <Badge className={c.status === "posted" ? "bg-mint-50 text-mint-700 ring-mint-500/20" : "bg-amber-50 text-amber-800 ring-amber-450/30"}>
                    {c.status === "posted" ? "Posted" : `${c.counted} of ${c.total} counted`}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <CountSheetModal id={open} onClose={() => { setOpen(null); mutate(); }} />
    </>
  );
}

function CountSheetModal({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { company, can } = useSession();
  const toast = useToast();
  const { data, mutate } = useApi<CountSheet>(id ? `/api/counts/${id}` : null);
  const [values, setValues] = useState<Record<number, { counted: string; reason: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setValues(Object.fromEntries(data.lines.map((l) => [l.id, { counted: l.counted === null ? "" : String(l.counted), reason: l.reason }])));
  }, [data]);

  async function save(): Promise<boolean> {
    if (!data) return false;
    try {
      await put(`/api/counts/${data.id}/lines`, data.lines.map((l) => ({ line_id: l.id, counted: values[l.id]?.counted === "" ? null : Number(values[l.id]?.counted), reason: values[l.id]?.reason ?? "" })));
      await mutate();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  }

  const open = data?.status === "open";
  return (
    <Modal open={id !== null} onClose={onClose} title={data?.title ?? "Count"} wide>
      {!data ? (
        <Spinner />
      ) : (
        <>
          <p className="text-sm text-pine-700/70">{open ? "Count loose tablets too. A box of 100 with one strip missing is 90." : "Posted. Differences were applied to stock."}</p>
          <table className="table mt-3">
            <thead>
              <tr><th>Medicine</th><th>Batch</th>{data.lines[0]?.expected !== null && <th className="text-right">System</th>}<th className="text-right">Counted</th><th>Reason if different</th>{!open && <th className="text-right">Value</th>}</tr>
            </thead>
            <tbody>
              {data.lines.map((l) => {
                const v = values[l.id] ?? { counted: "", reason: "" };
                const diff = l.expected !== null && v.counted !== "" ? Number(v.counted) - l.expected : null;
                return (
                  <tr key={l.id}>
                    <td className="font-medium">{l.product}<span className="block text-xs font-normal text-pine-700/60">{l.unit_label}s, pack of {l.pack_size}</span></td>
                    <td><ExpiryStamp batch={l.batch_no} expiry={l.expiry} /></td>
                    {l.expected !== null && <td className="text-right text-pine-700/70 tabular-nums">{l.expected}</td>}
                    <td className="text-right">
                      {open ? (
                        <input className="input w-24 py-1 text-right tabular-nums" inputMode="numeric" value={v.counted} onChange={(e) => setValues({ ...values, [l.id]: { ...v, counted: e.target.value.replace(/\D/g, "") } })} aria-label={`Counted ${l.product}`} />
                      ) : (
                        <span className="tabular-nums">{l.counted}</span>
                      )}
                      {diff !== null && diff !== 0 && <span className={`block text-xs ${diff < 0 ? "text-recall-600" : "text-mint-700"}`}>{diff > 0 ? "+" : ""}{diff}</span>}
                    </td>
                    <td>{open ? <input className="input py-1" value={v.reason} onChange={(e) => setValues({ ...values, [l.id]: { ...v, reason: e.target.value } })} aria-label="Reason" /> : <span className="text-pine-700/70">{l.reason}</span>}</td>
                    {!open && <td className="text-right tabular-nums">{l.difference_value !== null ? money(l.difference_value, company.currency) : ""}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!open && (
            <p className="mt-3 text-right text-sm text-pine-700/80">
              Net difference {money(data.lines.reduce((s, l) => s + n(l.difference_value), 0), company.currency)} at cost
            </p>
          )}
          <ErrorNote message={error} />
          {open && (
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" onClick={async () => { if (await save()) toast("Count saved"); }}>Save</Button>
              {can("owner", "pharmacist") && (
                <Button
                  loading={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    if (await save()) {
                      try {
                        await post(`/api/counts/${data.id}/post`);
                        toast("Differences applied to stock");
                        mutate();
                      } catch (err) {
                        setError((err as Error).message);
                      }
                    }
                    setBusy(false);
                  }}
                >
                  Post differences
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
