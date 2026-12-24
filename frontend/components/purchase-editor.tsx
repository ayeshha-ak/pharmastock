"use client";

import { AlertTriangle, CheckCircle2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ProductPicker } from "@/components/product-picker";
import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Button, ErrorNote, Field, Input, Modal, Select } from "@/components/ui";
import { del, post, put, useApi } from "@/lib/api";
import { money, n, price, todayIn } from "@/lib/format";
import type { Purchase, Supplier } from "@/lib/types";

interface Row {
  product_id: number;
  product: string;
  pack_label: string;
  pack_size: number;
  batch_no: string;
  expiry: string; // yyyy-mm
  packs: string;
  bonus_packs: string;
  pack_price: string;
  discount_percent: string;
  pack_mrp: string;
}

/** Medicines show expiry as a month; the batch is good until the last day of that month. */
function monthEnd(month: string): string | null {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function rowAmount(r: Row) {
  const gross = n(r.pack_price) * n(r.packs);
  return gross - (gross * n(r.discount_percent)) / 100;
}

export function PurchaseEditor({ purchase }: { purchase?: Purchase }) {
  const { company } = useSession();
  const router = useRouter();
  const toast = useToast();
  const { data: suppliers } = useApi<Supplier[]>("/api/suppliers");
  const [head, setHead] = useState({
    supplier_id: purchase?.supplier_id ? String(purchase.supplier_id) : "",
    supplier_invoice_no: purchase?.supplier_invoice_no ?? "",
    invoice_date: purchase?.invoice_date ?? todayIn(company.timezone),
    extra_discount: String(purchase?.extra_discount ?? "0"),
    tax: String(purchase?.tax ?? "0"),
    notes: purchase?.notes ?? "",
  });
  const [rows, setRows] = useState<Row[]>(
    purchase?.lines.map((l) => ({
      product_id: l.product_id,
      product: l.product,
      pack_label: l.pack_label,
      pack_size: l.pack_size,
      batch_no: l.batch_no,
      expiry: l.expiry ? l.expiry.slice(0, 7) : "",
      packs: String(l.packs || ""),
      bonus_packs: String(l.bonus_packs || ""),
      pack_price: n(l.pack_price) ? String(l.pack_price) : "",
      discount_percent: n(l.discount_percent) ? String(l.discount_percent) : "",
      pack_mrp: String(l.pack_mrp),
    })) ?? [],
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "post" | null>(null);
  const [result, setResult] = useState<{ purchase: Purchase; warnings: string[] } | null>(null);
  const cur = company.currency;

  const subtotal = rows.reduce((s, r) => s + rowAmount(r), 0);
  const total = subtotal - n(head.extra_discount) + n(head.tax);
  const factor = subtotal ? total / subtotal : 1;
  const mrpValue = rows.reduce((s, r) => s + n(r.pack_mrp) * (n(r.packs) + n(r.bonus_packs)), 0);
  const bonusValue = rows.reduce((s, r) => s + n(r.pack_price) * n(r.bonus_packs), 0);
  const margin = mrpValue ? ((mrpValue - total) / mrpValue) * 100 : 0;

  const setRow = (i: number, k: keyof Row) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: k === "batch_no" ? e.target.value.toUpperCase() : e.target.value } : r)));

  function body() {
    return {
      supplier_id: Number(head.supplier_id),
      supplier_invoice_no: head.supplier_invoice_no,
      invoice_date: head.invoice_date,
      extra_discount: n(head.extra_discount),
      tax: n(head.tax),
      notes: head.notes,
      lines: rows.map((r) => ({
        product_id: r.product_id,
        batch_no: r.batch_no,
        expiry: monthEnd(r.expiry),
        packs: n(r.packs),
        bonus_packs: n(r.bonus_packs),
        pack_price: n(r.pack_price),
        discount_percent: n(r.discount_percent),
        pack_mrp: n(r.pack_mrp),
      })),
    };
  }

  async function save(andPost: boolean) {
    if (!head.supplier_id) return setError("Choose the distributor.");
    setBusy(andPost ? "post" : "save");
    setError(null);
    try {
      const saved = purchase ? await put<Purchase>(`/api/purchases/${purchase.id}`, body()) : await post<Purchase>("/api/purchases", body());
      if (andPost) {
        const r = await post<{ purchase: Purchase; warnings: string[] }>(`/api/purchases/${saved.id}/post`);
        setResult(r);
      } else {
        toast("Draft saved");
        router.replace(`/app/purchases/${saved.id}`);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="panel grid gap-3 p-5 sm:grid-cols-4">
        <Field label="Distributor" className="sm:col-span-2">
          {(id) => (
            <Select id={id} value={head.supplier_id} onChange={(e) => setHead({ ...head, supplier_id: e.target.value })}>
              <option value="">Choose</option>
              {suppliers?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Their invoice no.">{(id) => <Input id={id} value={head.supplier_invoice_no} onChange={(e) => setHead({ ...head, supplier_invoice_no: e.target.value })} />}</Field>
        <Field label="Invoice date">{(id) => <Input id={id} type="date" value={head.invoice_date} onChange={(e) => setHead({ ...head, invoice_date: e.target.value })} />}</Field>
      </div>

      <div className="panel overflow-x-auto">
        <table className="table min-w-[1000px]">
          <thead>
            <tr>
              <th className="w-[22%]">Medicine</th>
              <th>Batch no.</th>
              <th>Expiry</th>
              <th className="text-right">Packs</th>
              <th className="text-right">Bonus</th>
              <th className="text-right">Trade price</th>
              <th className="text-right">Disc %</th>
              <th className="text-right">Printed price</th>
              <th className="text-right">Amount</th>
              <th className="text-right">Cost / unit</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const units = (n(r.packs) + n(r.bonus_packs)) * r.pack_size;
              const unitCost = units ? (rowAmount(r) * factor) / units : 0;
              const unitMrp = n(r.pack_mrp) / r.pack_size;
              const exp = monthEnd(r.expiry);
              const short = exp && (new Date(exp).getTime() - Date.now()) / 864e5 < 180;
              return (
                <tr key={`${r.product_id}-${i}`}>
                  <td>
                    <p className="font-medium text-pine-900 dark:text-white">{r.product}</p>
                    <p className="text-xs text-pine-700/60">{r.pack_label} of {r.pack_size}</p>
                  </td>
                  <td><input className="input stamp w-28 py-1.5" value={r.batch_no} onChange={setRow(i, "batch_no")} aria-label="Batch number" /></td>
                  <td>
                    <input type="month" className={`input w-36 py-1.5 ${short ? "border-amber-450" : ""}`} value={r.expiry} onChange={setRow(i, "expiry")} aria-label="Expiry month" />
                    {short && <p className="mt-0.5 text-[11px] text-amber-700">Short dated</p>}
                  </td>
                  {(["packs", "bonus_packs", "pack_price", "discount_percent", "pack_mrp"] as const).map((k) => (
                    <td key={k} className="text-right">
                      <input className="input w-20 py-1.5 text-right tabular-nums" inputMode="decimal" value={r[k]} onChange={setRow(i, k)} aria-label={k.replace("_", " ")} />
                    </td>
                  ))}
                  <td className="text-right tabular-nums">{price(rowAmount(r))}</td>
                  <td className="text-right tabular-nums">
                    {unitCost ? unitCost.toFixed(2) : "-"}
                    {unitCost > 0 && unitMrp > 0 && <span className="block text-[11px] text-pine-700/60">{Math.round(((unitMrp - unitCost) / unitMrp) * 100)}% margin</span>}
                  </td>
                  <td>
                    <button onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} className="rounded p-1 text-foil-400 hover:text-recall-600" aria-label={`Remove ${r.product}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="px-5 py-6 text-sm text-pine-700/60">Add the first medicine from the invoice below.</p>}
      </div>
        <div>
          <ProductPicker
            exclude={[]}
            onPick={(p) =>
              setRows((rs) => [
                ...rs,
                { product_id: p.id, product: p.display_name, pack_label: p.pack_label, pack_size: p.pack_size, batch_no: "", expiry: "", packs: "", bonus_packs: "", pack_price: String((n(p.pack_mrp) * 0.85).toFixed(2)), discount_percent: "", pack_mrp: String(p.pack_mrp) },
              ])
            }
          />
        </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <Field label="Notes">{(id) => <Input id={id} value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} placeholder="Anything about this delivery" />}</Field>
        <div className="panel space-y-2 p-5 text-sm">
          <div className="flex justify-between"><span>Items</span><span className="tabular-nums">{price(subtotal)}</span></div>
          <div className="flex items-center justify-between gap-3"><span>Invoice discount</span><input className="input w-28 py-1 text-right" value={head.extra_discount} onChange={(e) => setHead({ ...head, extra_discount: e.target.value })} aria-label="Invoice discount" /></div>
          <div className="flex items-center justify-between gap-3"><span>Tax</span><input className="input w-28 py-1 text-right" value={head.tax} onChange={(e) => setHead({ ...head, tax: e.target.value })} aria-label="Tax" /></div>
          <div className="flex justify-between border-t border-foil-200 pt-2 font-display text-xl font-semibold"><span>To pay</span><span className="tabular-nums">{money(total, cur, 2)}</span></div>
          <p className="text-xs text-pine-700/70">Free bonus worth {money(bonusValue, cur)}. Sells for {money(mrpValue, cur)}, a {margin.toFixed(1)}% margin.</p>
        </div>
      </div>

      <ErrorNote message={error} />
      <div className="flex flex-wrap justify-end gap-2">
        {purchase && (
          <Button variant="ghost" onClick={async () => { await del(`/api/purchases/${purchase.id}`); router.replace("/app/purchases"); }}>
            Delete draft
          </Button>
        )}
        <Button variant="secondary" loading={busy === "save"} disabled={!rows.length} onClick={() => save(false)}>Save draft</Button>
        <Button loading={busy === "post"} disabled={!rows.length} onClick={() => save(true)}>Add to stock</Button>
      </div>

      <Modal open={!!result} onClose={() => router.replace("/app/purchases")} title="Delivery added to stock">
        {result && (
          <>
            <p className="flex items-center gap-2 text-sm text-pine-800"><CheckCircle2 className="size-5 text-mint-600" /> {result.purchase.lines.length} items, {money(result.purchase.total, cur, 2)} owed to {result.purchase.supplier} by {result.purchase.due_date}.</p>
            {result.warnings.length > 0 && (
              <ul className="mt-4 space-y-2 text-sm">
                {result.warnings.map((w) => (
                  <li key={w} className="flex gap-2 rounded-lg bg-amber-50 p-2.5 text-amber-900"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {w}</li>
                ))}
              </ul>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => router.replace("/app/short-book")}>Open short book</Button>
              <Button onClick={() => router.replace("/app/purchases")}>Done</Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
