"use client";

import { ScrollText } from "lucide-react";
import { useMemo, useState } from "react";

import { useSession } from "@/components/session";
import { EmptyState, PageHeader, Select, Spinner } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";

interface Entry {
  id: number;
  action: string;
  entity: string;
  entity_id: number | null;
  details: Record<string, unknown>;
  user: string | null;
  ip: string;
  created_at: string;
}

const AREAS = ["sale", "purchase", "stock", "count", "claim", "cash", "expense", "customer", "product", "supplier", "fridge", "staff", "user"];

export default function AuditPage() {
  const { company } = useSession();
  const { data } = useApi<Entry[]>("/api/audit");
  const [area, setArea] = useState("");
  const rows = useMemo(() => (area ? data?.filter((e) => e.action.startsWith(area)) : data), [data, area]);
  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Discounts, voids, returns, stock corrections, price changes and sign-ins, with who did them."
        actions={
          <Select className="w-auto" value={area} onChange={(e) => setArea(e.target.value)} aria-label="Filter">
            <option value="">All activity</option>
            {AREAS.map((a) => <option key={a} value={a}>{a[0].toUpperCase() + a.slice(1)}</option>)}
          </Select>
        }
      />
      <div className="panel">
        {!rows ? <Spinner /> : rows.length === 0 ? <EmptyState icon={<ScrollText className="size-5" />} title="Nothing recorded" /> : (
          <ul className="divide-y divide-foil-100">
            {rows.map((e) => (
              <li key={e.id} className="grid gap-1 px-5 py-3 text-sm sm:grid-cols-[160px_1fr] sm:gap-4">
                <span className="text-xs text-pine-700/60 tabular-nums">{fmtDateTime(e.created_at, company.timezone)}</span>
                <span>
                  <span className="font-medium">{e.user ?? "System"}</span>{" "}
                  <span className="text-pine-800/80">{e.action.split(".")[1]?.replaceAll("_", " ")} {e.entity}{e.entity_id ? ` ${e.entity_id}` : ""}</span>
                  {Object.keys(e.details).length > 0 && (
                    <span className="ml-2 text-xs text-pine-700/60">
                      {Object.entries(e.details).map(([k, v]) => `${k.replaceAll("_", " ")}: ${Array.isArray(v) ? v.join(" to ") : String(v)}`).join(", ")}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
