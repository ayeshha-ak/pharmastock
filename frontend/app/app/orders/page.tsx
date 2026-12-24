"use client";

import { ClipboardList, FileDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Button, EmptyState, PageHeader, Spinner } from "@/components/ui";
import { post, useApi } from "@/lib/api";
import { money } from "@/lib/format";
import type { Num, Purchase, ShortItem } from "@/lib/types";

interface Item {
  product_id: number;
  product: string;
  pack_label: string;
  pack_size: number;
  on_hand: number;
  on_hand_text: string;
  on_order: number;
  daily_sales: number;
  reorder_point: number;
  suggested_packs: number;
  short_requests: number;
  reasons: string[];
  estimated_cost: Num;
}
interface Group {
  supplier_id: number | null;
  supplier: string;
  items: Item[];
  estimated_cost: Num;
}

export default function OrdersPage() {
  const { company } = useSession();
  const router = useRouter();
  const toast = useToast();
  const { data } = useApi<{ groups: Group[]; not_in_catalog: ShortItem[] }>("/api/reorder");
  const [packs, setPacks] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const cur = company.currency;

  async function draft(g: Group) {
    if (!g.supplier_id) return;
    setBusy(g.supplier_id);
    try {
      const p = await post<Purchase>("/api/purchases/from-suggestions", {
        supplier_id: g.supplier_id,
        items: g.items.map((i) => ({ product_id: i.product_id, packs: packs[i.product_id] ?? i.suggested_packs })),
      });
      toast(`Order ${p.number} saved as a draft`);
      router.push(`/app/purchases/${p.id}`);
    } catch (err) {
      toast((err as Error).message, "error");
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader title="Order list" subtitle={`Enough stock for the delivery time plus ${company.cover_days} days of sales, and everything customers asked for.`} />
      {!data ? (
        <Spinner />
      ) : data.groups.length === 0 && data.not_in_catalog.length === 0 ? (
        <div className="panel"><EmptyState icon={<ClipboardList className="size-5" />} title="Nothing to order" text="Every selling item has enough stock for now." /></div>
      ) : (
        <div className="space-y-6">
          {data.groups.map((g) => (
            <section key={g.supplier ?? "none"} className="panel overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
                <div>
                  <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">{g.supplier}</h2>
                  <p className="text-sm text-pine-700/70">{g.items.length} items, about {money(g.estimated_cost, cur)}</p>
                </div>
                {g.supplier_id && (
                  <div className="flex gap-2">
                    <a href={`/api/reorder/${g.supplier_id}.pdf`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm text-pine-800 ring-1 ring-foil-300 hover:bg-foil-50">
                      <FileDown className="size-4" /> Order sheet
                    </a>
                    <Button loading={busy === g.supplier_id} onClick={() => draft(g)}>Save as draft order</Button>
                  </div>
                )}
              </div>
              <table className="table mt-3">
                <thead><tr><th>Medicine</th><th>Why</th><th className="text-right">In stock</th><th className="text-right">Sells / day</th><th className="text-right">Order</th></tr></thead>
                <tbody>
                  {g.items.map((i) => (
                    <tr key={i.product_id}>
                      <td className="font-medium">{i.product}</td>
                      <td className="text-pine-700/80">{i.reasons.join(", ")}</td>
                      <td className="text-right tabular-nums">{i.on_hand_text}{i.on_order > 0 && <span className="block text-xs text-pine-700/60">{i.on_order} on order</span>}</td>
                      <td className="text-right text-pine-700/70 tabular-nums">{i.daily_sales || "-"}</td>
                      <td className="text-right">
                        <span className="inline-flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            className="input w-20 py-1 text-right tabular-nums"
                            value={packs[i.product_id] ?? i.suggested_packs}
                            onChange={(e) => setPacks({ ...packs, [i.product_id]: Number(e.target.value) })}
                            aria-label={`Packs of ${i.product}`}
                          />
                          <span className="w-12 text-left text-xs text-pine-700/60">{i.pack_label}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
          {data.not_in_catalog.length > 0 && (
            <section className="panel p-5">
              <h2 className="font-display text-lg font-semibold text-pine-900 dark:text-white">Asked for, not in the catalogue</h2>
              <p className="text-sm text-pine-700/70">Add these as medicines first, or ask a distributor if they carry them.</p>
              <ul className="mt-3 divide-y divide-foil-100 text-sm">
                {data.not_in_catalog.map((s) => (
                  <li key={s.id} className="flex justify-between py-2"><span className="font-medium">{s.name}</span><span className="text-pine-700/70">{s.customer_name} {s.customer_phone}</span></li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
