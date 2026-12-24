"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";

import { PurchaseEditor } from "@/components/purchase-editor";
import { useSession } from "@/components/session";
import { ExpiryStamp, PageHeader, Spinner } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDate, money, n, price } from "@/lib/format";
import type { Purchase } from "@/lib/types";

export default function PurchasePage() {
  const { id } = useParams<{ id: string }>();
  const { company } = useSession();
  const { data: p } = useApi<Purchase>(`/api/purchases/${id}`);
  if (!p) return <Spinner />;
  const back = (
    <Link href="/app/purchases" className="mb-4 inline-flex items-center gap-1 text-sm text-pine-700/80 hover:text-pine-900">
      <ArrowLeft className="size-4" /> Deliveries
    </Link>
  );
  if (p.status === "draft") {
    return (
      <>
        {back}
        <PageHeader title={`Draft ${p.number}`} subtitle={`For ${p.supplier}. Fill in batch numbers and expiry when the goods arrive.`} />
        <PurchaseEditor purchase={p} />
      </>
    );
  }
  return (
    <>
      {back}
      <PageHeader title={`${p.supplier}, invoice ${p.supplier_invoice_no || p.number}`} subtitle={`Received ${fmtDate(p.invoice_date)}. Payment due ${fmtDate(p.due_date)}.`} />
      <div className="panel overflow-x-auto">
        <table className="table">
          <thead>
            <tr><th>Medicine</th><th>Batch</th><th className="text-right">Packs + bonus</th><th className="text-right">Trade price</th><th className="text-right">Disc</th><th className="text-right">Amount</th><th className="text-right">Cost / unit</th><th className="text-right">Price / unit</th></tr>
          </thead>
          <tbody>
            {p.lines.map((l) => (
              <tr key={l.id}>
                <td className="font-medium">{l.product}</td>
                <td><ExpiryStamp batch={l.batch_no} expiry={l.expiry} /></td>
                <td className="text-right tabular-nums">{l.packs}{l.bonus_packs ? ` + ${l.bonus_packs}` : ""} {l.pack_label}</td>
                <td className="text-right tabular-nums">{price(l.pack_price)}</td>
                <td className="text-right tabular-nums">{n(l.discount_percent) ? `${n(l.discount_percent)}%` : "-"}</td>
                <td className="text-right tabular-nums">{price(l.amount)}</td>
                <td className="text-right tabular-nums">{n(l.unit_cost).toFixed(2)}</td>
                <td className="text-right tabular-nums">{price(l.unit_mrp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ml-auto w-80 space-y-1 border-t border-foil-200 p-5 text-sm">
          <div className="flex justify-between"><span>Items</span><span className="tabular-nums">{price(p.subtotal)}</span></div>
          {n(p.extra_discount) > 0 && <div className="flex justify-between"><span>Invoice discount</span><span className="tabular-nums">-{price(p.extra_discount)}</span></div>}
          {n(p.tax) > 0 && <div className="flex justify-between"><span>Tax</span><span className="tabular-nums">{price(p.tax)}</span></div>}
          <div className="flex justify-between font-display text-lg font-semibold"><span>Total</span><span className="tabular-nums">{money(p.total, company.currency, 2)}</span></div>
          <p className="text-xs text-pine-700/70">Bonus worth {money(p.bonus_value, company.currency)}, {n(p.margin_percent).toFixed(1)}% margin at printed prices.</p>
        </div>
      </div>
    </>
  );
}
