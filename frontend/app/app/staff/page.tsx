"use client";

import { UserPlus } from "lucide-react";
import { useState } from "react";

import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Badge, Button, ErrorNote, Field, Input, Modal, PageHeader, Select, Spinner } from "@/components/ui";
import { patch, post, useApi } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import type { Role, User } from "@/lib/types";

const ROLE: Record<Role, { label: string; text: string }> = {
  owner: { label: "Owner", text: "Everything, including costs, profit, users and settings." },
  pharmacist: { label: "Pharmacist", text: "Sells controlled medicines, voids bills, posts counts and corrections." },
  cashier: { label: "Counter", text: "Bills, returns, customers and udhaar. Never sees cost or profit." },
  storekeeper: { label: "Store", text: "Deliveries, distributors, claims and blind counts. Cannot sell." },
};

export default function StaffPage() {
  const { user, company } = useSession();
  const toast = useToast();
  const { data: staff, mutate } = useApi<User[]>("/api/staff");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ full_name: "", email: "", role: "cashier" as Role, password: "" });
  const [error, setError] = useState<string | null>(null);

  async function update(member: User, changes: Partial<User>) {
    try {
      await patch(`/api/staff/${member.id}`, changes);
      toast("Saved");
      mutate();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  return (
    <>
      <PageHeader title="Users" subtitle="Everyone signs in as themselves, so every bill, discount and correction has a name on it." actions={<Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>Add user</Button>} />
      <dl className="mb-6 grid gap-px overflow-hidden rounded-2xl bg-foil-200 sm:grid-cols-2 xl:grid-cols-4">
        {Object.values(ROLE).map((r) => (
          <div key={r.label} className="bg-white p-4 dark:bg-[#0f211d]">
            <dt className="text-sm font-medium text-pine-900 dark:text-white">{r.label}</dt>
            <dd className="mt-1 text-xs text-pine-700/70">{r.text}</dd>
          </div>
        ))}
      </dl>
      <div className="panel overflow-x-auto">
        {!staff ? <Spinner /> : (
          <table className="table">
            <thead><tr><th>Name</th><th>Role</th><th>Last sign-in</th><th /></tr></thead>
            <tbody>
              {staff.map((m) => (
                <tr key={m.id} className={m.is_active ? "" : "opacity-55"}>
                  <td><p className="font-medium">{m.full_name} {m.id === user.id && <Badge>You</Badge>}</p><p className="text-xs text-pine-700/60">{m.email}</p></td>
                  <td>
                    <Select className="w-auto py-1" value={m.role} disabled={m.id === user.id} aria-label={`Role for ${m.full_name}`} onChange={(e) => update(m, { role: e.target.value as Role })}>
                      {Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </Select>
                  </td>
                  <td className="text-pine-700/70">{m.last_login_at ? fmtDateTime(m.last_login_at, company.timezone) : "Never"}</td>
                  <td className="text-right">{m.id !== user.id && <Button size="sm" variant={m.is_active ? "ghost" : "secondary"} onClick={() => update(m, { is_active: !m.is_active })}>{m.is_active ? "Deactivate" : "Reactivate"}</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add a user">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              await post("/api/staff", form);
              toast(`${form.full_name} can now sign in`);
              setAdding(false);
              setForm({ full_name: "", email: "", role: "cashier", password: "" });
              mutate();
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        >
          <Field label="Full name">{(id) => <Input id={id} required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />}</Field>
          <Field label="Email">{(id) => <Input id={id} type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
          <Field label="Role" hint={ROLE[form.role].text}>
            {(id) => <Select id={id} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>}
          </Field>
          <Field label="Temporary password" hint="At least 8 characters. Share it privately; they can change it in Settings.">
            {(id) => <Input id={id} type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}
          </Field>
          <ErrorNote message={error} />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button><Button type="submit">Add user</Button></div>
        </form>
      </Modal>
    </>
  );
}
