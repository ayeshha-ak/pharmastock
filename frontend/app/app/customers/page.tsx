"use client";

import { AlertTriangle, PhoneCall, Plus, Users } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { ProductPicker } from "@/components/product-picker";
import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Badge, Button, EmptyState, ErrorNote, Field, Input, Modal, PageHeader, Select, Spinner, Tabs } from "@/components/ui";
import { patch, post, qs, useApi } from "@/lib/api";
import { METHOD_LABEL, ago, fmtDate, fmtDateTime, money, n, price } from "@/lib/format";
import type { Customer, Product, Refill, Sale } from "@/lib/types";

function CustomersInner() {
  const params = useSearchParams();
  const [tab, setTab] = useState<"all" | "owing" | "refills">((params.get("tab") as "refills") || "all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const { company } = useSession();
  const { data, mutate } = useApi<Customer[]>(tab === "refills" ? null : `/api/customers${qs({ q, owing: tab === "owing" ? "true" : "" })}`);
  const owed = data?.reduce((s, c) => s + Math.max(n(c.balance), 0), 0) ?? 0;

  return (
    <>
      <PageHeader
        title="Customers and udhaar"
        subtitle={tab === "owing" ? `${money(owed, company.currency)} owed to the shop` : "Allergies show on every bill. Regular medicines get a reminder before they run out."}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add customer</Button>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={tab} onChange={setTab} options={[{ value: "all", label: "Everyone" }, { value: "owing", label: "Owes money" }, { value: "refills", label: "Refill calls" }]} />
        {tab !== "refills" && <Input className="max-w-xs" placeholder="Name or mobile" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customers" />}
      </div>
      {tab === "refills" ? (
        <RefillCalls onOpen={setOpen} />
      ) : (
        <div className="panel overflow-x-auto">
          {!data ? (
            <Spinner />
          ) : data.length === 0 ? (
            <EmptyState icon={<Users className="size-5" />} title="No customers here" text="Add regular customers to track udhaar, allergies and refills." />
          ) : (
            <table className="table">
              <thead><tr><th>Customer</th><th>Visits</th><th>Last visit</th><th className="text-right">Spent</th><th className="text-right">Udhaar limit</th><th className="text-right">Owes</th></tr></thead>
              <tbody>
                {data.map((c) => (
                  <tr key={c.id} className="cursor-pointer" onClick={() => setOpen(c.id)}>
                    <td>
                      <p className="font-medium text-pine-900 dark:text-white">{c.full_name}</p>
                      <p className="text-xs text-pine-700/60">{c.phone}{c.allergies && <span className="ml-2 text-recall-600">Allergy: {c.allergies}</span>}</p>
                    </td>
                    <td className="tabular-nums">{c.visits}</td>
                    <td className="text-pine-700/70">{ago(c.last_visit)}</td>
                    <td className="text-right tabular-nums">{price(c.spent)}</td>
                    <td className="text-right text-pine-700/70 tabular-nums">{n(c.credit_limit) ? price(c.credit_limit) : "-"}</td>
                    <td className={`text-right font-medium tabular-nums ${n(c.balance) > 0 ? "text-amber-700" : "text-foil-400"}`}>{price(c.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      <CustomerModal id={open} onClose={() => { setOpen(null); mutate(); }} />
      <Modal open={adding} onClose={() => setAdding(false)} title="Add customer">
        <CustomerForm onSaved={(c) => { setAdding(false); mutate(); setOpen(c.id); }} />
      </Modal>
    </>
  );
}

function RefillCalls({ onOpen }: { onOpen: (id: number) => void }) {
  const toast = useToast();
  const { data, mutate } = useApi<Refill[]>("/api/refills/due?days=7");
  if (!data) return <Spinner />;
  if (!data.length) return <div className="panel"><EmptyState icon={<PhoneCall className="size-5" />} title="No calls to make" text="Nobody's regular medicine runs out in the next 7 days." /></div>;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="panel divide-y divide-foil-100">
      {data.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
          <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(r.customer_id)}>
            <p className="font-medium text-pine-900 dark:text-white">{r.customer}</p>
            <p className="text-sm text-pine-700/70">{r.product}, {r.quantity_text} every {r.every_days} days</p>
          </button>
          <span className={`text-sm ${r.next_due < today ? "text-recall-600" : "text-pine-800"}`}>{r.next_due < today ? "ran out " : "due "}{fmtDate(r.next_due, { day: "numeric", month: "short" })}</span>
          <Badge className={r.in_stock ? "bg-mint-50 text-mint-700 ring-mint-500/20" : "bg-amber-50 text-amber-800 ring-amber-450/30"}>{r.in_stock ? "In stock" : "Order first"}</Badge>
          <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1.5 rounded-lg bg-pine-900 px-3 py-1.5 text-sm text-white hover:bg-pine-800"><PhoneCall className="size-4" /> {r.phone}</a>
          <Button size="sm" variant="ghost" onClick={async () => { await post(`/api/refills/${r.id}/contacted`); toast(`Marked ${r.customer} as called`); mutate(); }}>
            {r.last_contacted_at ? `Called ${ago(r.last_contacted_at)}` : "Mark called"}
          </Button>
        </div>
      ))}
    </div>
  );
}

function CustomerForm({ customer, onSaved }: { customer?: Customer; onSaved: (c: Customer) => void }) {
  const { can } = useSession();
  const [f, setF] = useState({
    full_name: customer?.full_name ?? "",
    phone: customer?.phone ?? "",
    email: customer?.email ?? "",
    allergies: customer?.allergies ?? "",
    notes: customer?.notes ?? "",
    credit_limit: String(customer?.credit_limit ?? "0"),
  });
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const body: Record<string, unknown> = { ...f, email: f.email || null, credit_limit: Number(f.credit_limit) || 0 };
        if (!can("owner", "pharmacist")) delete body.credit_limit;
        try {
          onSaved(customer ? await patch<Customer>(`/api/customers/${customer.id}`, body) : await post<Customer>("/api/customers", body));
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">{(id) => <Input id={id} required value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />}</Field>
        <Field label="Mobile">{(id) => <Input id={id} required minLength={5} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}</Field>
      </div>
      <Field label="Allergies" hint="Shown at the counter every time">{(id) => <Input id={id} value={f.allergies} onChange={(e) => setF({ ...f, allergies: e.target.value })} placeholder="Penicillin, aspirin" />}</Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Email" hint="For refill reminders">{(id) => <Input id={id} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>
        {can("owner", "pharmacist") && <Field label="Udhaar limit" hint="0 means no credit">{(id) => <Input id={id} inputMode="decimal" value={f.credit_limit} onChange={(e) => setF({ ...f, credit_limit: e.target.value })} />}</Field>}
      </div>
      <Field label="Notes">{(id) => <Input id={id} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />}</Field>
      <ErrorNote message={error} />
      <div className="flex justify-end"><Button type="submit">Save</Button></div>
    </form>
  );
}

function CustomerModal({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { company } = useSession();
  const toast = useToast();
  const { data, mutate } = useApi<{ customer: Customer; payments: { id: number; amount: string; method: string; note: string; created_at: string }[]; refills: Refill[] }>(id ? `/api/customers/${id}` : null);
  const { data: bills } = useApi<Sale[]>(id ? `/api/sales?customer_id=${id}` : null);
  const [editing, setEditing] = useState(false);
  const [pay, setPay] = useState({ amount: "", method: "cash" });
  const [refillProduct, setRefillProduct] = useState<Product | null>(null);
  const [refill, setRefill] = useState({ quantity: "30", every_days: "30" });
  const [error, setError] = useState<string | null>(null);
  const cur = company.currency;

  return (
    <Modal open={id !== null} onClose={() => { setEditing(false); onClose(); }} title={data?.customer.full_name ?? "Customer"} wide>
      {!data ? (
        <Spinner />
      ) : editing ? (
        <CustomerForm customer={data.customer} onSaved={() => { setEditing(false); mutate(); }} />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="text-sm text-pine-700/80">
              <p>{data.customer.phone} {data.customer.email && `, ${data.customer.email}`}</p>
              {data.customer.allergies && <p className="mt-1 flex items-center gap-1.5 text-recall-700"><AlertTriangle className="size-4" /> Allergic to {data.customer.allergies}</p>}
              {data.customer.notes && <p className="mt-1">{data.customer.notes}</p>}
            </div>
            <Button variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
          </div>

          <section className="rounded-xl bg-foil-50 p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-sm text-pine-700/70">Udhaar balance</p>
                <p className="font-display text-2xl font-semibold text-pine-900 tabular-nums">{money(data.customer.balance, cur)}</p>
                <p className="text-xs text-pine-700/60">Limit {n(data.customer.credit_limit) ? money(data.customer.credit_limit, cur) : "none (cash only)"}</p>
              </div>
              {n(data.customer.balance) > 0 && (
                <form
                  className="flex items-end gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setError(null);
                    try {
                      const r = await post<{ balance: string }>(`/api/customers/${data.customer.id}/payments`, { amount: Number(pay.amount), method: pay.method });
                      toast(`Received. ${data.customer.full_name} now owes ${money(r.balance, cur)}`);
                      setPay({ amount: "", method: "cash" });
                      mutate();
                    } catch (err) {
                      setError((err as Error).message);
                    }
                  }}
                >
                  <Input className="w-28" placeholder="Amount" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} aria-label="Amount received" />
                  <Select className="w-36" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} aria-label="Method">
                    {["cash", "card", "mobile_wallet", "bank_transfer"].map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
                  </Select>
                  <Button type="submit" disabled={!pay.amount}>Receive</Button>
                </form>
              )}
            </div>
            <ErrorNote message={error} />
          </section>

          <section>
            <h3 className="font-medium text-pine-900">Regular medicines</h3>
            <ul className="mt-2 divide-y divide-foil-100 text-sm">
              {data.refills.map((r) => (
                <li key={r.id} className="flex items-center justify-between py-2">
                  <span>{r.product}, {r.quantity_text} every {r.every_days} days</span>
                  <span className="text-pine-700/70">next {fmtDate(r.next_due, { day: "numeric", month: "short" })}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_6rem_6rem_auto] sm:items-end">
              {refillProduct ? (
                <div className="rounded-lg border border-mint-500 bg-mint-50 px-3 py-2 text-sm">{refillProduct.display_name}</div>
              ) : (
                <ProductPicker onPick={(p) => { setRefillProduct(p); setRefill({ quantity: String(Math.min(p.pack_size, 30)), every_days: "30" }); }} placeholder="Add a regular medicine" />
              )}
              <Input aria-label="Units each time" value={refill.quantity} onChange={(e) => setRefill({ ...refill, quantity: e.target.value })} placeholder="Units" />
              <Input aria-label="Every how many days" value={refill.every_days} onChange={(e) => setRefill({ ...refill, every_days: e.target.value })} placeholder="Days" />
              <Button
                variant="secondary"
                disabled={!refillProduct}
                onClick={async () => {
                  await post(`/api/customers/${data.customer.id}/refills`, { product_id: refillProduct?.id, quantity: Number(refill.quantity), every_days: Number(refill.every_days) });
                  setRefillProduct(null);
                  mutate();
                }}
              >
                Add
              </Button>
            </div>
          </section>

          <section>
            <h3 className="font-medium text-pine-900">Recent bills</h3>
            <ul className="mt-2 divide-y divide-foil-100 text-sm">
              {bills?.slice(0, 10).map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="truncate">{b.number} <span className="text-pine-700/60">{fmtDateTime(b.sold_at, company.timezone)}</span> <span className="text-pine-700/70">{b.lines.map((l) => l.product).join(", ")}</span></span>
                  <span className="shrink-0 tabular-nums">{METHOD_LABEL[b.payment_method]} {price(b.total)}</span>
                </li>
              ))}
              {bills?.length === 0 && <li className="py-2 text-pine-700/60">No bills yet.</li>}
            </ul>
          </section>
        </div>
      )}
    </Modal>
  );
}

export default function CustomersPage() {
  return (
    <Suspense>
      <CustomersInner />
    </Suspense>
  );
}
