"use client";

import clsx from "clsx";
import { AlertTriangle, ChevronLeft, ChevronRight, Printer, Receipt, Undo2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Badge, Button, EmptyState, ErrorNote, ExpiryStamp, Field, Input, Modal, PageHeader, Spinner } from "@/components/ui";
import { post, qs, useApi } from "@/lib/api";
import { METHOD_LABEL, addDays, fmtDate, fmtDateTime, fmtTime, money, n, price, todayIn } from "@/lib/format";
import { discardBill, useOfflineQueue } from "@/lib/offline";
import type { Sale } from "@/lib/types";

interface ReviewLine {
  id: number;
  sale_id: number;
  number: string;
  sold_at: string;
  product: string;
  quantity: number;
  cashier: string | null;
  note: string;
}

function SalesInner() {
  const { company, can } = useSession();
  const params = useSearchParams();
  const today = todayIn(company.timezone);
  const [day, setDay] = useState(today);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Sale | null>(null);
  const { data, mutate } = useApi<Sale[]>(`/api/sales${qs(q.trim().length > 1 ? { q } : { day })}`);
  const { bills } = useOfflineQueue();
  const cur = company.currency;
  const completed = data?.filter((s) => s.status === "completed") ?? [];
  const total = completed.reduce((s, x) => s + n(x.total), 0);

  return (
    <>
      <PageHeader
        title="Bills"
        subtitle={q ? "Search results" : `${completed.length} bills, ${money(total, cur)} on ${fmtDate(day)}`}
        actions={
          <div className="flex items-center gap-2">
            <Input className="w-56" placeholder="Bill no, customer or phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search bills" />
            {!q && (
              <div className="flex items-center rounded-lg ring-1 ring-foil-300">
                <button className="p-2 hover:bg-foil-50" onClick={() => setDay(addDays(day, -1))} aria-label="Previous day"><ChevronLeft className="size-4" /></button>
                <input type="date" className="bg-transparent px-1 text-sm" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Day" />
                <button className="p-2 hover:bg-foil-50 disabled:opacity-30" disabled={day >= today} onClick={() => setDay(addDays(day, 1))} aria-label="Next day"><ChevronRight className="size-4" /></button>
              </div>
            )}
          </div>
        }
      />

      {bills.length > 0 && (
        <div className="panel mb-5 border-amber-450/40 p-4">
          <p className="text-sm font-medium text-pine-900">{bills.length} bill{bills.length > 1 ? "s" : ""} saved offline on this computer</p>
          <ul className="mt-2 space-y-1 text-sm">
            {bills.map((b) => (
              <li key={b.client_ref} className="flex items-center justify-between gap-3">
                <span className="text-pine-700/80">
                  {fmtDateTime(b.sold_at, company.timezone)}, {money(b.total_preview, cur)}
                  {b.error && <span className="ml-2 text-recall-600">Rejected: {b.error}</span>}
                </span>
                {b.error && <Button size="sm" variant="ghost" onClick={() => discardBill(b.client_ref)}>Discard</Button>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {can("owner", "pharmacist") && <ReviewPanel highlight={params.get("review") === "1"} />}

      <div className="panel overflow-x-auto">
        {!data ? (
          <Spinner />
        ) : data.length === 0 ? (
          <EmptyState icon={<Receipt className="size-5" />} title="No bills" text={q ? "Nothing matches that search." : "No bills on this day."} />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Bill</th>
                <th>Time</th>
                <th>Items</th>
                <th>Customer</th>
                <th>By</th>
                <th>Paid by</th>
                <th className="text-right">Total</th>
                {can("owner", "pharmacist") && <th className="text-right">Profit</th>}
              </tr>
            </thead>
            <tbody>
              {data.map((s) => (
                <tr key={s.id} className="cursor-pointer" onClick={() => setOpen(s)}>
                  <td>
                    <span className={clsx("font-medium", s.status === "voided" ? "text-foil-400 line-through" : "text-pine-900 dark:text-white")}>{s.number}</span>
                    {s.offline && <Badge className="ml-2 bg-amber-50 text-amber-800 ring-amber-450/30">offline</Badge>}
                    {n(s.returned_amount) > 0 && <Badge className="ml-2">returned</Badge>}
                  </td>
                  <td className="text-pine-700/70 tabular-nums">{q ? fmtDateTime(s.sold_at, company.timezone) : fmtTime(s.sold_at, company.timezone)}</td>
                  <td className="max-w-64 truncate text-pine-700/80">{s.lines.map((l) => l.product).join(", ")}</td>
                  <td>{s.customer ?? <span className="text-foil-400">Walk-in</span>}</td>
                  <td className="text-pine-700/70">{s.cashier}</td>
                  <td>{METHOD_LABEL[s.payment_method]}</td>
                  <td className="text-right font-medium tabular-nums">{price(s.total)}</td>
                  {can("owner", "pharmacist") && <td className="text-right text-pine-700/70 tabular-nums">{s.profit !== null ? price(s.profit) : ""}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <SaleModal sale={open} onClose={() => setOpen(null)} onChanged={(s) => { setOpen(s); mutate(); }} />
    </>
  );
}

function ReviewPanel({ highlight }: { highlight: boolean }) {
  const toast = useToast();
  const { company } = useSession();
  const { data, mutate } = useApi<ReviewLine[]>("/api/sales/review");
  const [note, setNote] = useState<Record<number, string>>({});
  if (!data?.length) return null;
  return (
    <div className={clsx("panel mb-5 p-5", highlight && "ring-4 ring-recall-500/15")}>
      <h2 className="flex items-center gap-2 font-medium text-pine-900"><AlertTriangle className="size-4 text-recall-500" /> Offline sales to check</h2>
      <p className="mt-1 text-sm text-pine-700/70">These were sold while offline but the system had no stock for them. Count the shelf (Medicines, then Adjust), then mark each one checked.</p>
      <ul className="mt-3 divide-y divide-foil-100">
        {data.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
            <span className="font-medium">{r.number}</span>
            <span className="text-pine-700/70">{fmtDateTime(r.sold_at, company.timezone)}</span>
            <span>{r.product}, {r.quantity} units</span>
            <Input className="ml-auto w-56" placeholder="What did you find?" value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} aria-label="Note" />
            <Button
              size="sm"
              disabled={(note[r.id] ?? "").length < 3}
              onClick={async () => {
                await post(`/api/sale-lines/${r.id}/resolve`, { note: note[r.id] });
                toast("Marked as checked");
                mutate();
              }}
            >
              Mark checked
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SaleModal({ sale, onClose, onChanged }: { sale: Sale | null; onClose: () => void; onChanged: (s: Sale) => void }) {
  const { company, can } = useSession();
  const toast = useToast();
  const [mode, setMode] = useState<"view" | "void" | "return">("view");
  const [reason, setReason] = useState("");
  const [qty, setQty] = useState<Record<number, number>>({});
  const [restock, setRestock] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cur = company.currency;

  function close() {
    setMode("view");
    setReason("");
    setQty({});
    setError(null);
    onClose();
  }

  async function doVoid() {
    if (!sale) return;
    setBusy(true);
    setError(null);
    try {
      const s = await post<Sale>(`/api/sales/${sale.id}/void`, { reason });
      toast(`${s.number} voided and stock put back`);
      setMode("view");
      onChanged(s);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function doReturn() {
    if (!sale) return;
    const items = Object.entries(qty).filter(([, v]) => v > 0).map(([k, v]) => ({ sale_line_id: Number(k), quantity: v }));
    if (!items.length) return setError("Enter how many units come back.");
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ number: string; refund: string; method: string; sale: Sale }>(`/api/sales/${sale.id}/returns`, { items, reason, restock });
      toast(`${r.number}: refund ${money(r.refund, cur, 2)} ${r.method === "credit" ? "to the udhaar account" : "in cash"}`);
      setMode("view");
      setQty({});
      onChanged(r.sale);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!sale} onClose={close} title={sale ? `Bill ${sale.number}` : ""} wide>
      {sale && (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-pine-700/80">
            <span>{fmtDateTime(sale.sold_at, company.timezone)}</span>
            <span>{sale.cashier}</span>
            <span>{METHOD_LABEL[sale.payment_method]}</span>
            {sale.customer && <span>{sale.customer}</span>}
            {sale.doctor_name && <span>Rx {sale.doctor_name} {sale.prescription_ref}</span>}
            {sale.status === "voided" && <span className="text-recall-600">Voided: {sale.void_reason}</span>}
          </div>
          <table className="table mt-4">
            <thead>
              <tr>
                <th>Medicine</th>
                <th>Batch</th>
                <th className="text-right">Qty</th>
                <th className="text-right">Amount</th>
                {mode === "return" && <th className="text-right">Return</th>}
              </tr>
            </thead>
            <tbody>
              {sale.lines.map((l) => (
                <tr key={l.id}>
                  <td>
                    {l.product}
                    {l.returned > 0 && <span className="ml-2 text-xs text-pine-700/60">{l.returned} returned</span>}
                    {l.needs_review && <span className="ml-2 text-xs text-recall-600">needs check</span>}
                  </td>
                  <td>{l.batch_no ? <ExpiryStamp batch={l.batch_no} expiry={l.expiry} /> : <span className="text-foil-400">none</span>}</td>
                  <td className="text-right tabular-nums">{l.quantity_text}</td>
                  <td className="text-right tabular-nums">{price(l.total)}</td>
                  {mode === "return" && (
                    <td className="text-right">
                      <input
                        type="number"
                        min={0}
                        max={l.quantity - l.returned}
                        className="input w-20 py-1 text-right"
                        value={qty[l.id] ?? ""}
                        placeholder="0"
                        aria-label={`Units of ${l.product} to return`}
                        onChange={(e) => setQty({ ...qty, [l.id]: Math.min(Number(e.target.value), l.quantity - l.returned) })}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 ml-auto w-64 space-y-1 text-sm">
            {n(sale.discount) > 0 && <div className="flex justify-between text-pine-700/70"><span>Discount</span><span className="tabular-nums">-{price(sale.discount)}</span></div>}
            <div className="flex justify-between font-medium"><span>Total</span><span className="tabular-nums">{money(sale.total, cur, 2)}</span></div>
            {n(sale.returned_amount) > 0 && <div className="flex justify-between text-pine-700/70"><span>Returned</span><span className="tabular-nums">-{price(sale.returned_amount)}</span></div>}
            {sale.profit !== null && <div className="flex justify-between text-pine-700/70"><span>Profit</span><span className="tabular-nums">{price(sale.profit)}</span></div>}
          </div>

          {mode !== "view" && (
            <div className="mt-5 space-y-3 rounded-xl bg-foil-50 p-4">
              <Field label={mode === "void" ? "Why is this bill being voided?" : "Why is it coming back?"}>
                {(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={mode === "void" ? "Wrong item billed" : "Sealed strip, doctor changed medicine"} />}
              </Field>
              {mode === "return" && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="accent-mint-600" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
                  Sealed and fit to sell again (otherwise it is written off)
                </label>
              )}
              <ErrorNote message={error} />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setMode("view")}>Cancel</Button>
                <Button variant={mode === "void" ? "danger" : "primary"} loading={busy} disabled={reason.trim().length < 3} onClick={mode === "void" ? doVoid : doReturn}>
                  {mode === "void" ? "Void bill" : "Record return"}
                </Button>
              </div>
            </div>
          )}

          {mode === "view" && (
            <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-foil-200 pt-4">
              <a href={`/api/sales/${sale.id}/receipt.pdf`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium text-pine-900 ring-1 ring-foil-300 hover:bg-foil-50">
                <Printer className="size-4" /> Receipt
              </a>
              {sale.status === "completed" && (
                <Button variant="secondary" icon={<Undo2 className="size-4" />} onClick={() => setMode("return")}>Return items</Button>
              )}
              {sale.status === "completed" && can("owner", "pharmacist") && !sale.lines.some((l) => l.returned) && (
                <Button variant="danger" onClick={() => setMode("void")}>Void</Button>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

export default function SalesPage() {
  return (
    <Suspense>
      <SalesInner />
    </Suspense>
  );
}
