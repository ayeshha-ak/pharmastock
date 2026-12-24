"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { AuthShell } from "@/components/auth-shell";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { post } from "@/lib/api";

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ pharmacy_name: "", slug: "", city: "", phone: "", full_name: "", email: "", password: "" });
  const [starter, setStarter] = useState(true);
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setForm((f) => ({
      ...f,
      [k]: k === "slug" ? slugify(value) : value,
      ...(k === "pharmacy_name" && !slugTouched ? { slug: slugify(value) } : {}),
    }));
    if (k === "slug") setSlugTouched(true);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await post("/api/auth/register", { ...form, starter_catalog: starter });
      router.replace("/app/purchases/new");
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Set up your pharmacy"
      subtitle={
        <>
          Already registered?{" "}
          <Link href="/login" className="font-medium text-mint-700 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Pharmacy name">{(id) => <Input id={id} required minLength={2} value={form.pharmacy_name} onChange={set("pharmacy_name")} />}</Field>
        <Field label="Public page address" hint={form.slug ? `Customers check medicines at /p/${form.slug}` : "Letters, numbers and hyphens"}>
          {(id) => <Input id={id} required minLength={3} value={form.slug} onChange={set("slug")} />}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="City">{(id) => <Input id={id} value={form.city} onChange={set("city")} />}</Field>
          <Field label="Phone">{(id) => <Input id={id} value={form.phone} onChange={set("phone")} />}</Field>
        </div>
        <Field label="Your name">{(id) => <Input id={id} required minLength={2} autoComplete="name" value={form.full_name} onChange={set("full_name")} />}</Field>
        <Field label="Email">{(id) => <Input id={id} type="email" required autoComplete="email" value={form.email} onChange={set("email")} />}</Field>
        <Field label="Password" hint="At least 8 characters">
          {(id) => <Input id={id} type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={set("password")} />}
        </Field>
        <label className="flex items-start gap-3 rounded-xl border border-foil-300 bg-white p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-mint-600" checked={starter} onChange={(e) => setStarter(e.target.checked)} />
          <span>
            <span className="font-medium text-pine-900">Start with 72 common medicines</span>
            <span className="block text-xs text-pine-700/70">Salts, strengths and pack sizes filled in. Edit prices as stock arrives.</span>
          </span>
        </label>
        <ErrorNote message={error} />
        <Button type="submit" loading={loading} className="w-full" size="lg">
          Create pharmacy
        </Button>
      </form>
    </AuthShell>
  );
}
