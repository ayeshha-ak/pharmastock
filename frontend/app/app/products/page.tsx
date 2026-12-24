"use client";

import { Download, Pill, Plus, Snowflake, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { ProductForm } from "@/components/product-form";
import { useToast } from "@/components/providers";
import { useSession } from "@/components/session";
import { Button, EmptyState, ErrorNote, ExpiryStamp, Input, Modal, PageHeader, ScheduleBadge, Select, Spinner, StockBadge, Tabs, Textarea } from "@/components/ui";
import { post, qs, useApi } from "@/lib/api";
import { matchesProduct, money, n, price } from "@/lib/format";
import type { Product } from "@/lib/types";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "low", label: "Running low" },
  { value: "out", label: "Out of stock" },
  { value: "near_expiry", label: "Near expiry" },
  { value: "expired", label: "Expired on shelf" },
  { value: "rx", label: "Prescription" },
  { value: "controlled", label: "Controlled" },
  { value: "cold", label: "Fridge" },
  { value: "inactive", label: "Archived" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

function ProductsInner() {
  const { company, can } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const [filter, setFilter] = useState<Filter>((params.get("filter") as Filter) || "all");
  const [q, setQ] = useState("");
  const [rack, setRack] = useState("");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const { data, mutate } = useApi<Product[]>(`/api/products${qs({ filter, rack })}`);
  const { data: racks } = useApi<{ rack: string; products: number }[]>("/api/racks");
  const today = new Date().toISOString().slice(0, 10);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!data || !term) return data;
    return data.filter((p) => p.barcode === q.trim() || matchesProduct(p, term));
  }, [data, q]);
  const value = data?.reduce((s, p) => s + n(p.stock_value), 0) ?? 0;

  return (
    <>
      <PageHeader
        title="Medicines"
        subtitle={data ? `${data.length} products${can("owner", "pharmacist", "storekeeper") ? `, ${money(value, company.currency)} at cost` : ""}` : "Loading"}
        actions={
          can("owner", "pharmacist", "storekeeper") && (
            <>
              <a href="/api/products-export.csv" className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm text-pine-800 hover:bg-pine-900/5">
                <Download className="size-4" /> Export
              </a>
              <Button variant="secondary" icon={<Upload className="size-4" />} onClick={() => setImporting(true)}>Import CSV</Button>
              <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add medicine</Button>
            </>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ ...f }))} />
      </div>
      <div className="mb-4 flex flex-wrap gap-3">
        <Input className="max-w-xs" placeholder="Brand, salt, maker or barcode" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search medicines" />
        <Select className="max-w-40" value={rack} onChange={(e) => setRack(e.target.value)} aria-label="Rack">
          <option value="">All racks</option>
          {racks?.map((r) => <option key={r.rack} value={r.rack}>Rack {r.rack} ({r.products})</option>)}
        </Select>
      </div>
      <div className="panel overflow-x-auto">
        {!rows ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState icon={<Pill className="size-5" />} title="No medicines here" text={filter === "all" ? "Add a medicine or import your distributor's price list." : "Nothing matches this filter. That's usually good news."} />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Medicine</th>
                <th>Rack</th>
                <th>In stock</th>
                <th>Nearest expiry</th>
                <th className="text-right">Price / pack</th>
                {can("owner", "pharmacist", "storekeeper") && <th className="text-right">Value at cost</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const near = p.nearest_expiry && (new Date(p.nearest_expiry).getTime() - new Date(today).getTime()) / 864e5 <= company.near_expiry_days;
                return (
                  <tr key={p.id} className="cursor-pointer" onClick={() => router.push(`/app/products/${p.id}`)}>
                    <td>
                      <Link href={`/app/products/${p.id}`} className="font-medium text-pine-900 hover:underline dark:text-white" onClick={(e) => e.stopPropagation()}>
                        {p.display_name}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-pine-700/70">
                        {p.generic || "No salt"}
                        <ScheduleBadge schedule={p.schedule} />
                        {p.cold_chain && <Snowflake className="size-3.5 text-sky-600" aria-label="Fridge" />}
                      </div>
                    </td>
                    <td className="text-pine-700/80">{p.rack || "-"}</td>
                    <td>
                      <StockBadge status={p.status} text={p.stock_text} />
                      {p.expired_stock > 0 && <span className="ml-2 text-xs text-recall-600">+{p.expired_stock} expired</span>}
                    </td>
                    <td><ExpiryStamp expiry={p.nearest_expiry} state={near ? "near" : "fresh"} compact /></td>
                    <td className="text-right tabular-nums">{price(p.pack_mrp)}</td>
                    {can("owner", "pharmacist", "storekeeper") && <td className="text-right text-pine-700/70 tabular-nums">{price(p.stock_value)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add medicine" wide>
        <ProductForm onSaved={(p) => { setAdding(false); mutate(); router.push(`/app/products/${p.id}`); }} />
      </Modal>
      <ImportModal open={importing} onClose={() => setImporting(false)} onDone={() => mutate()} />
    </>
  );
}

function ImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [csv, setCsv] = useState("brand,generic,strength,form,pack_size,strip_size,pack_mrp,barcode,rack,schedule\n");
  const [result, setResult] = useState<{ created: number; updated: number; errors: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="Import a price list" wide>
      <p className="text-sm text-pine-700/80">
        Paste CSV, or pick a file saved from Excel. The first line names the columns; only <span className="font-medium">brand</span> is required.
        A brand and strength that already exist are updated, using only the columns in the file.
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        className="mt-3 text-sm"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) setCsv(await file.text());
        }}
        aria-label="CSV file"
      />
      <Textarea className="stamp mt-3 h-48 text-xs" value={csv} onChange={(e) => setCsv(e.target.value)} aria-label="CSV text" />
      <ErrorNote message={error} />
      {result && (
        <div className="mt-3 rounded-lg bg-mint-50 p-3 text-sm text-mint-700">
          {result.created} added, {result.updated} updated.
          {result.errors.length > 0 && <ul className="mt-2 list-disc pl-5 text-recall-700">{result.errors.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Close</Button>
        <Button
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const r = await post<{ created: number; updated: number; errors: string[] }>("/api/products/import", { csv });
              setResult(r);
              toast(`${r.created + r.updated} medicines imported`);
              onDone();
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Import
        </Button>
      </div>
    </Modal>
  );
}

export default function ProductsPage() {
  return (
    <Suspense>
      <ProductsInner />
    </Suspense>
  );
}
