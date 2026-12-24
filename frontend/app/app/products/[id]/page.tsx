"use client";

import { ArrowLeft, Pencil, Snowflake } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { ProductForm } from "@/components/product-form";
import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Button, ErrorNote, ExpiryStamp, Field, Input, Modal, ScheduleBadge, Spinner, Stat, StockBadge } from "@/components/ui";
import { post, useApi } from "@/lib/api";
import { MOVEMENT_LABEL, fmtDateTime, money, n, price } from "@/lib/format";
import type { Batch, Movement, Product } from "@/lib/types";

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const { company, can } = useSession();
  const toast = useToast();
  const stock = can("owner", "pharmacist", "storekeeper");
  const { data: p, mutate } = useApi<Product>(`/api/products/${id}`);
  const { data: moves, mutate: mutateMoves } = useApi<Movement[]>(stock ? `/api/products/${id}/movements` : null);
  const { data: subs } = useApi<Product[]>(`/api/products/${id}/substitutes`);
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState<Batch | null>(null);

  if (!p) return <Spinner />;
  const cur = company.currency;
  const refresh = () => {
    mutate();
    mutateMoves();
  };

  return (
    <>
      <Link href="/app/products" className="mb-4 inline-flex items-center gap-1 text-sm text-pine-700/80 hover:text-pine-900">
        <ArrowLeft className="size-4" /> Medicines
      </Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-display text-[2rem] leading-tight font-semibold tracking-tight text-pine-900 dark:text-white">{p.display_name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-pine-700/80">
            <span>{p.generic || "No salt recorded"}</span>
            {p.manufacturer && <span>by {p.manufacturer}</span>}
            <ScheduleBadge schedule={p.schedule} />
            {p.cold_chain && <span className="flex items-center gap-1 text-sky-700"><Snowflake className="size-4" /> Fridge</span>}
            {!p.is_active && <span className="text-recall-600">Archived</span>}
          </div>
          {p.caution && <p className="mt-2 max-w-2xl text-sm text-amber-800">{p.caution}</p>}
        </div>
        {stock && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={async () => { await post("/api/short-items", { product_id: p.id, quantity: p.pack_size }); toast("Added to the short book"); }}>Add to order</Button>
            <Button icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>Edit</Button>
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Sellable stock" value={p.stock_text} tone={p.status === "out" ? "bad" : p.status === "low" ? "warn" : "good"} hint={`${p.stock} ${p.unit_label}s`} />
        <Stat label="Printed price" value={money(p.pack_mrp, cur)} hint={`${p.pack_label} of ${p.pack_size}${p.strip_size ? `, strip of ${p.strip_size}` : ""}, ${price(p.unit_mrp)} per ${p.unit_label}`} />
        <Stat label="Rack" value={p.rack || "-"} hint={p.barcode ? `Barcode ${p.barcode}` : "No barcode"} />
        {p.stock_value !== null ? (
          <Stat label="Value at cost" value={money(p.stock_value, cur)} hint={p.preferred_supplier ? `From ${p.preferred_supplier}` : "No usual distributor"} />
        ) : (
          <Stat label="Usual distributor" value={p.preferred_supplier ?? "-"} />
        )}
      </div>

      <section className="panel mt-6 overflow-x-auto">
        <h2 className="px-5 pt-5 font-display text-lg font-semibold text-pine-900 dark:text-white">Batches on the shelf</h2>
        <p className="px-5 text-sm text-pine-700/70">Bills always take from the top batch first.</p>
        <table className="table mt-3">
          <thead>
            <tr>
              <th>Batch and expiry</th>
              <th>Quantity</th>
              <th>Distributor</th>
              <th className="text-right">Price / {p.unit_label}</th>
              {stock && <th className="text-right">Cost / {p.unit_label}</th>}
              {can("owner", "pharmacist") && <th />}
            </tr>
          </thead>
          <tbody>
            {p.batches.length === 0 && (
              <tr><td colSpan={6} className="py-8 text-center text-pine-700/60">No stock. Receive a delivery to add a batch.</td></tr>
            )}
            {p.batches.map((b) => (
              <tr key={b.id}>
                <td>
                  <ExpiryStamp batch={b.batch_no} expiry={b.expiry} state={b.state} />
                  <span className="ml-2 text-xs text-pine-700/60">{b.state === "expired" ? "expired" : `${b.days_to_expiry} days left`}</span>
                </td>
                <td className="tabular-nums">{b.quantity_text}</td>
                <td className="text-pine-700/80">{b.supplier ?? "-"}</td>
                <td className="text-right tabular-nums">{price(b.unit_mrp)}</td>
                {stock && <td className="text-right text-pine-700/70 tabular-nums">{b.unit_cost !== null ? n(b.unit_cost).toFixed(2) : ""}</td>}
                {can("owner", "pharmacist") && (
                  <td className="text-right">
                    {b.state === "expired" ? (
                      <Button size="sm" variant="danger" onClick={async () => { const r = await post<{ written_off: string }>(`/api/batches/${b.id}/write-off`); toast(`Written off ${money(r.written_off, cur)}`); refresh(); }}>Write off</Button>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setAdjusting(b)}>Adjust</Button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        {stock && (
          <section className="panel overflow-x-auto">
            <h2 className="px-5 pt-5 font-display text-lg font-semibold text-pine-900 dark:text-white">Stock history</h2>
            <table className="table mt-3">
              <thead>
                <tr><th>When</th><th>What</th><th>Batch</th><th className="text-right">Change</th><th className="text-right">Batch left</th></tr>
              </thead>
              <tbody>
                {moves?.slice(0, 60).map((m) => (
                  <tr key={m.id}>
                    <td className="text-pine-700/70 tabular-nums">{fmtDateTime(m.created_at, company.timezone)}</td>
                    <td>
                      {MOVEMENT_LABEL[m.kind] ?? m.kind}
                      {m.reason && <span className="block text-xs text-pine-700/60">{m.reason}</span>}
                      {m.user && <span className="block text-xs text-pine-700/60">{m.user}</span>}
                    </td>
                    <td className="stamp text-xs">{m.batch_no}</td>
                    <td className={`text-right tabular-nums ${m.quantity < 0 ? "text-recall-600" : "text-mint-700"}`}>{m.quantity > 0 ? "+" : ""}{m.quantity}</td>
                    <td className="text-right text-pine-700/70 tabular-nums">{m.balance_after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        <section className="panel p-5">
          <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Same salt, other brands</h2>
          {!subs?.length ? (
            <p className="mt-2 text-sm text-pine-700/70">{p.generic ? "No other brand of this salt and strength in the catalogue." : "Add the salt to see substitutes."}</p>
          ) : (
            <ul className="mt-3 divide-y divide-foil-100">
              {subs.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2.5">
                  <Link href={`/app/products/${s.id}`} className="text-sm font-medium text-pine-900 hover:underline">{s.display_name}<span className="block text-xs font-normal text-pine-700/60">{s.manufacturer}</span></Link>
                  <div className="text-right"><StockBadge status={s.status} text={s.stock_text} /><p className="mt-1 text-xs text-pine-700/60 tabular-nums">{price(s.pack_mrp)} / {s.pack_label}</p></div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Modal open={editing} onClose={() => setEditing(false)} title={`Edit ${p.display_name}`} wide>
        <ProductForm product={p} onSaved={() => { setEditing(false); refresh(); toast("Saved"); }} />
      </Modal>
      <AdjustModal batch={adjusting} product={p} onClose={() => setAdjusting(null)} onDone={refresh} />
    </>
  );
}

function AdjustModal({ batch, product, onClose, onDone }: { batch: Batch | null; product: Product; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [direction, setDirection] = useState<"remove" | "add">("remove");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open={!!batch} onClose={onClose} title={`Adjust batch ${batch?.batch_no ?? ""}`}>
      <p className="text-sm text-pine-700/80">For breakage, damage or a strip found during cleaning. For full counts use Stock counts.</p>
      <div className="mt-4 flex gap-2">
        {(["remove", "add"] as const).map((d) => (
          <button key={d} onClick={() => setDirection(d)} className={`flex-1 rounded-lg px-3 py-2 text-sm ${direction === d ? "bg-pine-900 text-white" : "bg-foil-100 text-pine-800"}`}>
            {d === "remove" ? "Remove (damaged, lost)" : "Add (found)"}
          </button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-[8rem_1fr] gap-3">
        <Field label={`${product.unit_label}s`}>{(id) => <Input id={id} type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} />}</Field>
        <Field label="Reason">{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Strip torn while unpacking" />}</Field>
      </div>
      <ErrorNote message={error} />
      <div className="mt-5 flex justify-end">
        <Button
          disabled={!qty || reason.trim().length < 3}
          onClick={async () => {
            setError(null);
            try {
              const r = await post<{ quantity_text: string }>(`/api/batches/${batch?.id}/adjust`, { quantity: (direction === "remove" ? -1 : 1) * Number(qty), reason });
              toast(`Batch now holds ${r.quantity_text}`);
              setQty("");
              setReason("");
              onClose();
              onDone();
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        >
          Save adjustment
        </Button>
      </div>
    </Modal>
  );
}
