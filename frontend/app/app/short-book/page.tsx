"use client";

import { BookOpen, Globe, Phone } from "lucide-react";
import { useState } from "react";

import { ProductPicker } from "@/components/product-picker";
import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Badge, Button, EmptyState, Input, PageHeader, Spinner, Tabs } from "@/components/ui";
import { patch, post, qs, useApi } from "@/lib/api";
import { ago } from "@/lib/format";
import type { Product, ShortItem } from "@/lib/types";

const STATUS_TONE: Record<string, string> = {
  open: "bg-amber-50 text-amber-800 ring-amber-450/30",
  ordered: "bg-pine-50 text-pine-800 ring-pine-300/40",
  arrived: "bg-mint-50 text-mint-700 ring-mint-500/20",
  cancelled: "",
};

export default function ShortBookPage() {
  const toast = useToast();
  const { can } = useSession();
  const [tab, setTab] = useState<"open" | "arrived" | "cancelled">("open");
  const { data, mutate } = useApi<ShortItem[]>(`/api/short-items${qs({ status_filter: tab })}`);
  const [product, setProduct] = useState<Product | null>(null);
  const [form, setForm] = useState({ requested_name: "", customer_name: "", customer_phone: "", quantity: "1" });

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await post("/api/short-items", {
        product_id: product?.id ?? null,
        requested_name: product ? "" : form.requested_name,
        quantity: Number(form.quantity) * (product?.pack_size ?? 1),
        customer_name: form.customer_name,
        customer_phone: form.customer_phone,
      });
      toast("Added to the short book");
      setProduct(null);
      setForm({ requested_name: "", customer_name: "", customer_phone: "", quantity: "1" });
      mutate();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  async function setStatus(item: ShortItem, status: string) {
    await patch(`/api/short-items/${item.id}`, { status });
    mutate();
  }

  return (
    <>
      <PageHeader title="Short book" subtitle="Every medicine a customer asked for that we didn't have. It feeds the order list; arrivals are ticked off when the delivery is entered." />
      <form onSubmit={add} className="panel mb-6 grid gap-3 p-5 lg:grid-cols-[1.4fr_5rem_1fr_1fr_auto] lg:items-end">
        <div>
          <p className="label">Medicine</p>
          {product ? (
            <div className="flex items-center justify-between rounded-lg border border-mint-500 bg-mint-50 px-3 py-2 text-sm">
              {product.display_name}
              <button type="button" className="text-xs text-pine-700 underline" onClick={() => setProduct(null)}>change</button>
            </div>
          ) : (
            <div className="space-y-2">
              <ProductPicker onPick={setProduct} placeholder="From the catalogue" />
              <Input placeholder="Or type what was asked for" value={form.requested_name} onChange={(e) => setForm({ ...form, requested_name: e.target.value })} aria-label="Medicine not in catalogue" />
            </div>
          )}
        </div>
        <div><label className="label" htmlFor="sq">Packs</label><Input id="sq" type="number" min={1} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></div>
        <div><label className="label" htmlFor="sn">Customer</label><Input id="sn" value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} placeholder="Optional" /></div>
        <div><label className="label" htmlFor="sp">Mobile</label><Input id="sp" value={form.customer_phone} onChange={(e) => setForm({ ...form, customer_phone: e.target.value })} placeholder="To call when it arrives" /></div>
        <Button type="submit" disabled={!product && form.requested_name.trim().length < 2}>Add</Button>
      </form>

      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} options={[{ value: "open", label: "Waiting" }, { value: "arrived", label: "Arrived" }, { value: "cancelled", label: "Cancelled" }]} />
      </div>
      <div className="panel">
        {!data ? (
          <Spinner />
        ) : data.length === 0 ? (
          <EmptyState icon={<BookOpen className="size-5" />} title={tab === "open" ? "No one is waiting" : "Nothing here"} text={tab === "open" ? "Requests from the counter and the public page appear here." : undefined} />
        ) : (
          <ul className="divide-y divide-foil-100 dark:divide-white/5">
            {data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-pine-900 dark:text-white">
                    {s.name}
                    {!s.in_catalog && <span className="ml-2 text-xs font-normal text-pine-700/60">not in catalogue</span>}
                  </p>
                  <p className="text-xs text-pine-700/70">
                    {s.quantity_text}, {ago(s.created_at)}
                    {s.source === "online" && <span className="ml-2 inline-flex items-center gap-1 text-mint-700"><Globe className="size-3" /> from the public page</span>}
                  </p>
                </div>
                {s.customer_phone && (
                  <a href={`tel:${s.customer_phone}`} className="flex items-center gap-1.5 text-sm text-pine-800 hover:text-mint-700">
                    <Phone className="size-4" /> {s.customer_name} {s.customer_phone}
                  </a>
                )}
                <Badge className={STATUS_TONE[s.status]}>{s.status === "open" ? "Waiting" : s.status[0].toUpperCase() + s.status.slice(1)}</Badge>
                {(s.status === "open" || s.status === "ordered") && (
                  <div className="flex gap-1">
                    {s.status === "open" && can("owner", "pharmacist", "storekeeper") && <Button size="sm" variant="ghost" onClick={() => setStatus(s, "ordered")}>Ordered</Button>}
                    <Button size="sm" variant="ghost" onClick={() => setStatus(s, "arrived")}>Arrived</Button>
                    <Button size="sm" variant="ghost" onClick={() => setStatus(s, "cancelled")}>Cancel</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
