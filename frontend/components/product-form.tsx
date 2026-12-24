"use client";

import { useState } from "react";

import { Button, ErrorNote, Field, Input, Select } from "@/components/ui";
import { patch, post, useApi } from "@/lib/api";
import { FORMS, label } from "@/lib/format";
import type { Product, Supplier } from "@/lib/types";

const PACK_DEFAULTS: Record<string, { unit: string; pack: string }> = {
  tablet: { unit: "tablet", pack: "box" },
  capsule: { unit: "capsule", pack: "box" },
  syrup: { unit: "bottle", pack: "bottle" },
  suspension: { unit: "bottle", pack: "bottle" },
  injection: { unit: "vial", pack: "vial" },
  drops: { unit: "bottle", pack: "bottle" },
  cream: { unit: "tube", pack: "tube" },
  inhaler: { unit: "inhaler", pack: "inhaler" },
  sachet: { unit: "sachet", pack: "box" },
  device: { unit: "piece", pack: "piece" },
  other: { unit: "piece", pack: "pack" },
};

export function ProductForm({ product, onSaved }: { product?: Product; onSaved: (p: Product) => void }) {
  const { data: suppliers } = useApi<Supplier[]>("/api/suppliers");
  const [f, setF] = useState({
    brand: product?.brand ?? "",
    generic: product?.generic ?? "",
    strength: product?.strength ?? "",
    form: product?.form ?? "tablet",
    manufacturer: product?.manufacturer ?? "",
    barcode: product?.barcode ?? "",
    rack: product?.rack ?? "",
    schedule: product?.schedule ?? "otc",
    cold_chain: product?.cold_chain ?? false,
    unit_label: product?.unit_label ?? "tablet",
    pack_label: product?.pack_label ?? "box",
    pack_size: product?.pack_size ?? 10,
    strip_size: product?.strip_size ?? 10,
    sell_loose: product?.sell_loose ?? true,
    pack_mrp: String(product?.pack_mrp ?? ""),
    max_discount: product?.max_discount === null || product?.max_discount === undefined ? "" : String(product.max_discount),
    reorder_level: product?.reorder_level ?? "",
    preferred_supplier_id: product?.preferred_supplier_id ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const v = e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value;
    setF((old) => {
      const next = { ...old, [k]: v };
      if (k === "form" && !product) {
        const d = PACK_DEFAULTS[String(v)];
        next.unit_label = d.unit;
        next.pack_label = d.pack;
        if (!["tablet", "capsule"].includes(String(v))) {
          next.pack_size = 1;
          next.strip_size = "" as never;
        }
      }
      return next;
    });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      ...f,
      barcode: f.barcode || null,
      pack_size: Number(f.pack_size) || 1,
      strip_size: f.strip_size ? Number(f.strip_size) : null,
      pack_mrp: Number(f.pack_mrp) || 0,
      max_discount: f.max_discount === "" ? null : Number(f.max_discount),
      reorder_level: f.reorder_level === "" ? null : Number(f.reorder_level),
      preferred_supplier_id: f.preferred_supplier_id ? Number(f.preferred_supplier_id) : null,
    };
    try {
      onSaved(product ? await patch<Product>(`/api/products/${product.id}`, body) : await post<Product>("/api/products", body));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
        <Field label="Brand name">{(id) => <Input id={id} required value={f.brand} onChange={set("brand")} />}</Field>
        <Field label="Strength">{(id) => <Input id={id} value={f.strength} onChange={set("strength")} placeholder="500 mg" />}</Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Salt (generic)" hint="Brands with the same salt and strength are offered as substitutes">
          {(id) => <Input id={id} value={f.generic} onChange={set("generic")} placeholder="Paracetamol" />}
        </Field>
        <Field label="Manufacturer">{(id) => <Input id={id} value={f.manufacturer} onChange={set("manufacturer")} />}</Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Form">
          {(id) => (
            <Select id={id} value={f.form} onChange={set("form")}>
              {FORMS.map((x) => <option key={x} value={x}>{label(x)}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Sale rule">
          {(id) => (
            <Select id={id} value={f.schedule} onChange={set("schedule")}>
              <option value="otc">Over the counter</option>
              <option value="rx">Prescription</option>
              <option value="controlled">Controlled (register)</option>
            </Select>
          )}
        </Field>
        <Field label="Rack">{(id) => <Input id={id} value={f.rack} onChange={set("rack")} placeholder="A1" />}</Field>
      </div>
      <fieldset className="rounded-xl border border-foil-200 p-4">
        <legend className="px-1 text-sm font-medium text-pine-900">Pack</legend>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="One pack is a">{(id) => <Input id={id} value={f.pack_label} onChange={set("pack_label")} />}</Field>
          <Field label={`${f.unit_label}s per pack`}>{(id) => <Input id={id} type="number" min={1} value={f.pack_size} onChange={set("pack_size")} disabled={!!product && product.stock > 0} />}</Field>
          <Field label="Per strip" hint="Leave empty if none">{(id) => <Input id={id} type="number" min={1} value={f.strip_size ?? ""} onChange={set("strip_size")} />}</Field>
          <Field label="Smallest unit">{(id) => <Input id={id} value={f.unit_label} onChange={set("unit_label")} />}</Field>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-mint-600" checked={f.sell_loose} onChange={set("sell_loose")} /> Can be sold loose, one {f.unit_label} at a time
        </label>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Printed price per pack">{(id) => <Input id={id} type="number" step="0.01" min={0} value={f.pack_mrp} onChange={set("pack_mrp")} />}</Field>
        <Field label="Maximum discount %" hint="Empty: the shop's limit">{(id) => <Input id={id} type="number" min={0} max={100} value={f.max_discount} onChange={set("max_discount")} />}</Field>
        <Field label="Reorder below (units)" hint="Empty: worked out from sales">{(id) => <Input id={id} type="number" min={0} value={f.reorder_level} onChange={set("reorder_level")} />}</Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Usual distributor">
          {(id) => (
            <Select id={id} value={f.preferred_supplier_id} onChange={set("preferred_supplier_id")}>
              <option value="">Not set</option>
              {suppliers?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Barcode">{(id) => <Input id={id} value={f.barcode} onChange={set("barcode")} placeholder="Scan the box" />}</Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="accent-mint-600" checked={f.cold_chain} onChange={set("cold_chain")} /> Keep in the fridge (2 to 8 °C)
      </label>
      <ErrorNote message={error} />
      <div className="flex justify-end">
        <Button type="submit" loading={busy}>{product ? "Save changes" : "Add medicine"}</Button>
      </div>
    </form>
  );
}
