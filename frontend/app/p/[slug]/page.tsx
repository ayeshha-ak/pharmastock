"use client";

import { CheckCircle2, MapPin, Phone, Search } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { Mark } from "@/components/logo";
import { Button, ErrorNote, Field, Input, Modal, Spinner } from "@/components/ui";
import { api, post, qs, useApi } from "@/lib/api";
import { money } from "@/lib/format";

interface Pharmacy {
  name: string;
  slug: string;
  city: string;
  address: string;
  phone: string;
  license_no: string;
  currency: string;
}

interface Result {
  id: number;
  name: string;
  generic: string;
  form: string;
  pack: string;
  price: string;
  available: boolean;
  alternative_available: boolean;
  prescription_needed: boolean;
}

export default function PublicPharmacy() {
  const { slug } = useParams<{ slug: string }>();
  const { data: pharmacy, error } = useApi<Pharmacy>(`/api/public/p/${slug}`, { shouldRetryOnError: false });
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [asking, setAsking] = useState<{ name: string; id?: number } | null>(null);

  useEffect(() => {
    if (q.trim().length < 3) {
      setResults(null);
      return;
    }
    const t = setTimeout(() => {
      api<Result[]>(`/api/public/p/${slug}/search${qs({ q })}`).then(setResults).catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, slug]);

  if (error) {
    return (
      <main id="main" className="grid min-h-screen place-items-center px-5 text-center">
        <div>
          <h1 className="font-display text-3xl font-semibold text-pine-900">Pharmacy not found</h1>
          <p className="mt-2 text-pine-700/80">Check the link, or ask the pharmacy for their page address.</p>
        </div>
      </main>
    );
  }
  if (!pharmacy) return <Spinner />;

  return (
    <div className="min-h-screen">
      <header className="bg-pine-900 text-white">
        <div className="mx-auto max-w-3xl px-5 pt-10 pb-24">
          <p className="text-sm text-pine-200">{pharmacy.city}</p>
          <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight">{pharmacy.name}</h1>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-pine-100">
            {pharmacy.phone && (
              <a href={`tel:${pharmacy.phone}`} className="flex items-center gap-1.5 hover:text-white">
                <Phone className="size-4" aria-hidden />
                {pharmacy.phone}
              </a>
            )}
            {pharmacy.address && (
              <span className="flex items-center gap-1.5">
                <MapPin className="size-4" aria-hidden />
                {pharmacy.address}
              </span>
            )}
            {pharmacy.license_no && <span className="stamp text-xs text-pine-200">Licence {pharmacy.license_no}</span>}
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto -mt-14 max-w-3xl px-5 pb-20">
        <div className="panel p-5 shadow-lift">
          <label htmlFor="medicine" className="label">
            Is my medicine in stock?
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-foil-400" aria-hidden />
            <Input
              id="medicine"
              className="h-12 pl-11 text-base"
              placeholder="Type a brand or salt, e.g. paracetamol"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoComplete="off"
            />
          </div>
          <p className="mt-2 text-xs text-pine-700/70">We show whether it&apos;s available and the printed price. Call us to keep it aside.</p>
        </div>

        {results && (
          <div className="panel mt-4 divide-y divide-foil-100">
            {results.length === 0 && (
              <div className="p-6 text-center">
                <p className="text-pine-800">We couldn&apos;t find &ldquo;{q}&rdquo;.</p>
                <Button className="mt-3" variant="secondary" onClick={() => setAsking({ name: q })}>
                  Ask the pharmacy to order it
                </Button>
              </div>
            )}
            {results.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-medium text-pine-900">{r.name}</p>
                  <p className="text-sm text-pine-700/70">
                    {r.generic}, {r.pack}
                    {r.prescription_needed && <span className="ml-2 text-recall-700">Prescription needed</span>}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-pine-800 tabular-nums">{money(r.price, pharmacy.currency, 0)}</span>
                  {r.available ? (
                    <span className="rounded-full bg-mint-50 px-2.5 py-1 text-xs font-medium text-mint-700 ring-1 ring-mint-500/20">Available</span>
                  ) : (
                    <>
                      <span className="text-xs text-pine-700/70">{r.alternative_available ? "Same salt available" : "Not in stock"}</span>
                      <Button size="sm" variant="secondary" onClick={() => setAsking({ name: r.name, id: r.id })}>
                        Ask for it
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="mt-10 flex items-center justify-center gap-2 text-xs text-pine-700/60">
          <Mark className="size-5" /> Stock shown live by PharmaStock
        </p>
      </main>
      <RequestModal slug={slug} pharmacy={pharmacy} asking={asking} onClose={() => setAsking(null)} />
    </div>
  );
}

function RequestModal({
  slug,
  pharmacy,
  asking,
  onClose,
}: {
  slug: string;
  pharmacy: Pharmacy;
  asking: { name: string; id?: number } | null;
  onClose: () => void;
}) {
  const [form, setForm] = useState({ full_name: "", phone: "", quantity: 1 });
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setDone(null);
    setError(null);
  }, [asking]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!asking) return;
    setLoading(true);
    setError(null);
    try {
      const r = await post<{ message: string }>(`/api/public/p/${slug}/requests`, {
        ...form,
        medicine: asking.name,
        product_id: asking.id,
      });
      setDone(r.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={!!asking} onClose={onClose} title={`Ask ${pharmacy.name} for ${asking?.name ?? ""}`}>
      {done ? (
        <div className="text-center">
          <CheckCircle2 className="mx-auto size-10 text-mint-600" />
          <p className="mt-3 font-medium text-pine-900">Request sent</p>
          <p className="mt-1 text-sm text-pine-700/80">{done}</p>
          <Button className="mt-6" onClick={onClose}>
            Done
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Your name">{(id) => <Input id={id} required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />}</Field>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <Field label="Mobile">{(id) => <Input id={id} required minLength={7} inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}</Field>
            <Field label="Packs">{(id) => <Input id={id} type="number" min={1} max={50} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} />}</Field>
          </div>
          <ErrorNote message={error} />
          <Button type="submit" loading={loading} className="w-full">
            Send request
          </Button>
        </form>
      )}
    </Modal>
  );
}
