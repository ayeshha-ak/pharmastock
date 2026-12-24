"use client";

import { Copy, KeyRound, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Button, ErrorNote, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { patch, post } from "@/lib/api";
import type { Company } from "@/lib/types";

const TIMEZONES = ["Asia/Karachi", "Asia/Dubai", "Asia/Riyadh", "Asia/Kolkata", "Asia/Dhaka", "Europe/London", "UTC"];

export default function SettingsPage() {
  const { company, can, refresh } = useSession();
  return (
    <>
      <PageHeader title="Settings" subtitle={can("owner") ? "Pharmacy details, counter rules and your account." : "Your account."} />
      <div className="grid gap-6 lg:grid-cols-3">
        {can("owner") && <ShopSettings company={company} onSaved={refresh} />}
        <div className="space-y-6">
          {company.public_page_enabled && <PublicLink slug={company.slug} />}
          <PasswordCard />
        </div>
      </div>
    </>
  );
}

function ShopSettings({ company, onSaved }: { company: Company; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState(company);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof Company) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });
  const num = (k: keyof Company) => Number(f[k]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await patch("/api/company", {
        name: f.name, phone: f.phone, email: f.email || null, address: f.address, city: f.city, license_no: f.license_no, timezone: f.timezone,
        near_expiry_days: num("near_expiry_days"), dead_stock_days: num("dead_stock_days"), cover_days: num("cover_days"),
        cashier_max_discount: num("cashier_max_discount"), staff_max_discount: num("staff_max_discount"),
        fridge_min_c: num("fridge_min_c"), fridge_max_c: num("fridge_max_c"), receipt_footer: f.receipt_footer, public_page_enabled: f.public_page_enabled,
      });
      toast("Settings saved");
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel p-6 lg:col-span-2">
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <h2 className="font-display text-lg font-semibold sm:col-span-2">Pharmacy</h2>
        <Field label="Name">{(id) => <Input id={id} required value={f.name} onChange={set("name")} />}</Field>
        <Field label="Drug sale licence no." hint="Printed on receipts">{(id) => <Input id={id} value={f.license_no} onChange={set("license_no")} />}</Field>
        <Field label="Phone">{(id) => <Input id={id} value={f.phone} onChange={set("phone")} />}</Field>
        <Field label="Email" hint="Morning summary and online requests go here">{(id) => <Input id={id} type="email" value={f.email} onChange={set("email")} />}</Field>
        <Field label="Address">{(id) => <Input id={id} value={f.address} onChange={set("address")} />}</Field>
        <Field label="City">{(id) => <Input id={id} value={f.city} onChange={set("city")} />}</Field>
        <Field label="Time zone">{(id) => <Select id={id} value={f.timezone} onChange={set("timezone")}>{[...new Set([f.timezone, ...TIMEZONES])].map((t) => <option key={t}>{t}</option>)}</Select>}</Field>

        <h2 className="mt-4 font-display text-lg font-semibold sm:col-span-2">Counter</h2>
        <Field label="Most discount the counter can give (%)">{(id) => <Input id={id} type="number" min={0} max={100} step="0.5" value={f.cashier_max_discount} onChange={set("cashier_max_discount")} />}</Field>
        <Field label="Most discount the pharmacist can give (%)">{(id) => <Input id={id} type="number" min={0} max={100} step="0.5" value={f.staff_max_discount} onChange={set("staff_max_discount")} />}</Field>
        <Field label="Receipt footer" className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={f.receipt_footer} onChange={set("receipt_footer")} />}</Field>

        <h2 className="mt-4 font-display text-lg font-semibold sm:col-span-2">Stock</h2>
        <Field label="Warn about expiry this many days ahead">{(id) => <Input id={id} type="number" min={7} max={365} value={f.near_expiry_days} onChange={set("near_expiry_days")} />}</Field>
        <Field label="Orders cover this many days of sales">{(id) => <Input id={id} type="number" min={3} max={90} value={f.cover_days} onChange={set("cover_days")} />}</Field>
        <Field label="Call stock dead after this many days unsold">{(id) => <Input id={id} type="number" min={30} max={365} value={f.dead_stock_days} onChange={set("dead_stock_days")} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fridge min °C">{(id) => <Input id={id} type="number" step="0.1" value={f.fridge_min_c} onChange={set("fridge_min_c")} />}</Field>
          <Field label="Fridge max °C">{(id) => <Input id={id} type="number" step="0.1" value={f.fridge_max_c} onChange={set("fridge_max_c")} />}</Field>
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="size-4 accent-mint-600" checked={f.public_page_enabled} onChange={set("public_page_enabled")} /> Let customers check availability and request medicines on the public page
        </label>
        <div className="sm:col-span-2"><ErrorNote message={error} /></div>
        <div className="flex justify-end sm:col-span-2"><Button type="submit" loading={saving}>Save settings</Button></div>
      </form>
    </div>
  );
}

function PublicLink({ slug }: { slug: string }) {
  const toast = useToast();
  const url = typeof window === "undefined" ? `/p/${slug}` : `${window.location.origin}/p/${slug}`;
  return (
    <div className="panel p-6">
      <h2 className="font-display text-lg font-semibold">Public medicine page</h2>
      <p className="mt-1 text-sm text-pine-700/70">Share it on WhatsApp and Google Maps. Customers see whether a medicine is available, never your quantities or costs.</p>
      <div className="mt-3 flex gap-2">
        <Input readOnly value={url} aria-label="Public page link" />
        <Button variant="secondary" aria-label="Copy link" onClick={async () => { try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast("Couldn't copy the link", "error"); } }}>
          <Copy className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function PasswordCard() {
  const toast = useToast();
  const router = useRouter();
  const [form, setForm] = useState({ current_password: "", new_password: "" });
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="panel p-6">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          try {
            await post("/api/auth/password", form);
            setForm({ current_password: "", new_password: "" });
            toast("Password changed. Other devices were signed out.");
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><KeyRound className="size-4" /> Change password</h2>
        <Field label="Current password">{(id) => <Input id={id} type="password" autoComplete="current-password" required value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} />}</Field>
        <Field label="New password" hint="At least 8 characters">{(id) => <Input id={id} type="password" autoComplete="new-password" minLength={8} required value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} />}</Field>
        <ErrorNote message={error} />
        <Button type="submit" className="w-full">Update password</Button>
      </form>
      <Button variant="ghost" className="mt-3 w-full" icon={<LogOut className="size-4" />} onClick={async () => { await post("/api/auth/logout-all"); router.replace("/login"); }}>
        Sign out on all devices
      </Button>
    </div>
  );
}
