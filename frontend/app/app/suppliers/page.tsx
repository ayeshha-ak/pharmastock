"use client";

import { Plus, Truck } from "lucide-react";
import { useState } from "react";

import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Button, EmptyState, ErrorNote, Field, Input, Modal, PageHeader, Select, Spinner, Textarea } from "@/components/ui";
import { patch, post, useApi } from "@/lib/api";
import { METHOD_LABEL, fmtDate, money, n, price } from "@/lib/format";
import type { Supplier } from "@/lib/types";

interface Ledger {
  supplier: Supplier;
  entries: { date: string; kind: string; ref: string; debit: string | number; credit: string | number; balance: string | number; due_date?: string }[];
}

export default function SuppliersPage() {
  const { company } = useSession();
  const { data, mutate } = useApi<Supplier[]>("/api/suppliers");
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const [open, setOpen] = useState<Supplier | null>(null);
  const owed = data?.reduce((s, x) => s + n(x.balance), 0) ?? 0;
  const dueSoon = data?.reduce((s, x) => s + n(x.due_soon), 0) ?? 0;
  return (
    <>
      <PageHeader
        title="Distributors"
        subtitle={`${money(owed, company.currency)} owed in total, ${money(dueSoon, company.currency)} due in the next 7 days`}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>Add distributor</Button>}
      />
      <div className="panel overflow-x-auto">
        {!data ? (
          <Spinner />
        ) : data.length === 0 ? (
          <EmptyState icon={<Truck className="size-5" />} title="No distributors yet" text="Add the companies you buy from, with their credit days and return rules." />
        ) : (
          <table className="table">
            <thead>
              <tr><th>Distributor</th><th>Supplies</th><th>Credit</th><th>Takes returns until</th><th className="text-right">Due this week</th><th className="text-right">Balance</th></tr>
            </thead>
            <tbody>
              {data.map((s) => (
                <tr key={s.id} className="cursor-pointer" onClick={() => setOpen(s)}>
                  <td>
                    <p className="font-medium text-pine-900 dark:text-white">{s.name}</p>
                    <p className="text-xs text-pine-700/60">{[s.contact_person, s.phone].filter(Boolean).join(", ")}</p>
                  </td>
                  <td className="max-w-56 truncate text-pine-700/80">{s.manufacturers || "-"}</td>
                  <td>{s.credit_days} days</td>
                  <td>{s.return_cutoff_days > 0 ? `${s.return_cutoff_days} days before expiry` : s.return_cutoff_days === 0 ? "the expiry date" : `${-s.return_cutoff_days} days after expiry`}</td>
                  <td className={`text-right tabular-nums ${n(s.due_soon) > 0 ? "text-amber-700" : "text-foil-400"}`}>{price(s.due_soon)}</td>
                  <td className="text-right font-medium tabular-nums">{price(s.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === "new" ? "Add distributor" : "Edit distributor"} wide>
        {editing && <SupplierForm supplier={editing === "new" ? undefined : editing} onSaved={() => { setEditing(null); mutate(); }} />}
      </Modal>
      <LedgerModal supplier={open} onClose={() => setOpen(null)} onEdit={(s) => { setOpen(null); setEditing(s); }} onPaid={() => mutate()} />
    </>
  );
}

function SupplierForm({ supplier, onSaved }: { supplier?: Supplier; onSaved: () => void }) {
  const [f, setF] = useState({
    name: supplier?.name ?? "",
    contact_person: supplier?.contact_person ?? "",
    phone: supplier?.phone ?? "",
    email: supplier?.email ?? "",
    address: supplier?.address ?? "",
    manufacturers: supplier?.manufacturers ?? "",
    credit_days: supplier?.credit_days ?? 30,
    lead_time_days: supplier?.lead_time_days ?? 2,
    return_cutoff_days: supplier?.return_cutoff_days ?? 30,
    notes: supplier?.notes ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const body = { ...f, email: f.email || null, credit_days: Number(f.credit_days), lead_time_days: Number(f.lead_time_days), return_cutoff_days: Number(f.return_cutoff_days) };
        try {
          if (supplier) await patch(`/api/suppliers/${supplier.id}`, body);
          else await post("/api/suppliers", body);
          onSaved();
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">{(id) => <Input id={id} required value={f.name} onChange={set("name")} />}</Field>
        <Field label="Companies they supply">{(id) => <Input id={id} value={f.manufacturers} onChange={set("manufacturers")} />}</Field>
        <Field label="Contact person">{(id) => <Input id={id} value={f.contact_person} onChange={set("contact_person")} />}</Field>
        <Field label="Phone">{(id) => <Input id={id} value={f.phone} onChange={set("phone")} />}</Field>
        <Field label="Email">{(id) => <Input id={id} type="email" value={f.email} onChange={set("email")} />}</Field>
        <Field label="Address">{(id) => <Input id={id} value={f.address} onChange={set("address")} />}</Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Credit days">{(id) => <Input id={id} type="number" min={0} value={f.credit_days} onChange={set("credit_days")} />}</Field>
        <Field label="Delivery takes (days)">{(id) => <Input id={id} type="number" min={0} value={f.lead_time_days} onChange={set("lead_time_days")} />}</Field>
        <Field label="Returns accepted until" hint="Days before expiry (negative: after)">{(id) => <Input id={id} type="number" value={f.return_cutoff_days} onChange={set("return_cutoff_days")} />}</Field>
      </div>
      <Field label="Notes">{(id) => <Textarea id={id} value={f.notes} onChange={set("notes")} placeholder="Bonus schemes, order cut-off times" />}</Field>
      <ErrorNote message={error} />
      <div className="flex justify-end"><Button type="submit">Save</Button></div>
    </form>
  );
}

function LedgerModal({ supplier, onClose, onEdit, onPaid }: { supplier: Supplier | null; onClose: () => void; onEdit: (s: Supplier) => void; onPaid: () => void }) {
  const { company } = useSession();
  const toast = useToast();
  const { data, mutate } = useApi<Ledger>(supplier ? `/api/suppliers/${supplier.id}` : null);
  const [pay, setPay] = useState({ amount: "", method: "bank_transfer", reference: "" });
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open={!!supplier} onClose={onClose} title={supplier?.name ?? ""} wide>
      {!data ? (
        <Spinner />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm text-pine-700/70">Balance</p>
              <p className="font-display text-3xl font-semibold text-pine-900 tabular-nums">{money(data.supplier.balance, company.currency)}</p>
            </div>
            <Button variant="ghost" onClick={() => onEdit(data.supplier)}>Edit details</Button>
          </div>
          <form
            className="mt-4 flex flex-wrap items-end gap-2 rounded-xl bg-foil-50 p-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              try {
                await post(`/api/suppliers/${data.supplier.id}/payments`, { ...pay, amount: Number(pay.amount) });
                toast(`Payment of ${money(pay.amount, company.currency)} recorded`);
                setPay({ amount: "", method: "bank_transfer", reference: "" });
                mutate();
                onPaid();
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            <Field label="Pay" className="w-32">{(id) => <Input id={id} required inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />}</Field>
            <Field label="By" className="w-40">
              {(id) => (
                <Select id={id} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                  {["bank_transfer", "cash", "card", "mobile_wallet"].map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
                </Select>
              )}
            </Field>
            <Field label="Reference" className="flex-1">{(id) => <Input id={id} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder="Cheque or transfer no." />}</Field>
            <Button type="submit">Record payment</Button>
          </form>
          <ErrorNote message={error} />
          <table className="table mt-4">
            <thead><tr><th>Date</th><th>Entry</th><th className="text-right">Bill</th><th className="text-right">Paid</th><th className="text-right">Balance</th></tr></thead>
            <tbody>
              {data.entries.slice(0, 40).map((e, i) => (
                <tr key={i}>
                  <td className="text-pine-700/70">{fmtDate(e.date)}</td>
                  <td>{e.kind === "invoice" ? `Invoice ${e.ref}` : e.kind === "payment" ? `Payment, ${METHOD_LABEL[e.ref] ?? e.ref}` : `Credit note ${e.ref}`}{e.due_date && <span className="block text-xs text-pine-700/60">due {fmtDate(e.due_date)}</span>}</td>
                  <td className="text-right tabular-nums">{n(e.debit) ? price(e.debit) : ""}</td>
                  <td className="text-right text-mint-700 tabular-nums">{n(e.credit) ? price(e.credit) : ""}</td>
                  <td className="text-right tabular-nums">{price(e.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Modal>
  );
}
