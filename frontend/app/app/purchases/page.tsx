"use client";

import { PackageOpen, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useSession } from "@/components/session";
import { Badge, EmptyState, PageHeader, Spinner, Tabs } from "@/components/ui";
import { qs, useApi } from "@/lib/api";
import { fmtDate, money, n, price } from "@/lib/format";
import type { Purchase } from "@/lib/types";

export default function PurchasesPage() {
  const { company } = useSession();
  const router = useRouter();
  const [tab, setTab] = useState<"" | "draft" | "posted">("");
  const { data } = useApi<Purchase[]>(`/api/purchases${qs({ status_filter: tab })}`);
  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = data?.filter((p) => p.status === "posted" && p.invoice_date.startsWith(month)).reduce((s, p) => s + n(p.total), 0) ?? 0;
  return (
    <>
      <PageHeader
        title="Deliveries"
        subtitle={`${money(thisMonth, company.currency)} received this month`}
        actions={
          <Link href="/app/purchases/new" className="inline-flex h-10 items-center gap-2 rounded-lg bg-mint-600 px-4 text-sm font-medium text-white hover:bg-mint-700">
            <Plus className="size-4" /> Receive delivery
          </Link>
        }
      />
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} options={[{ value: "", label: "All" }, { value: "draft", label: "Drafts and orders" }, { value: "posted", label: "Added to stock" }]} />
      </div>
      <div className="panel overflow-x-auto">
        {!data ? (
          <Spinner />
        ) : data.length === 0 ? (
          <EmptyState icon={<PackageOpen className="size-5" />} title="No deliveries yet" text="Enter the distributor's invoice with batch numbers and expiry to add stock." />
        ) : (
          <table className="table">
            <thead>
              <tr><th>Ref</th><th>Distributor</th><th>Invoice</th><th>Date</th><th>Items</th><th className="text-right">Bonus value</th><th className="text-right">Margin</th><th className="text-right">Total</th></tr>
            </thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id} className="cursor-pointer" onClick={() => router.push(`/app/purchases/${p.id}`)}>
                  <td className="font-medium">
                    {p.number}
                    {p.status === "draft" && <Badge className="ml-2 bg-amber-50 text-amber-800 ring-amber-450/30">draft</Badge>}
                  </td>
                  <td>{p.supplier}</td>
                  <td className="text-pine-700/70">{p.supplier_invoice_no || "-"}</td>
                  <td className="text-pine-700/70">{fmtDate(p.invoice_date)}</td>
                  <td className="max-w-72 truncate text-pine-700/80">{p.lines.map((l) => l.product).join(", ")}</td>
                  <td className="text-right text-pine-700/70 tabular-nums">{price(p.bonus_value)}</td>
                  <td className="text-right text-pine-700/70 tabular-nums">{n(p.margin_percent).toFixed(1)}%</td>
                  <td className="text-right font-medium tabular-nums">{price(p.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
