"use client";

import { Bell } from "lucide-react";
import { useState } from "react";

import { useSession } from "@/components/session";
import { Badge, EmptyState, Modal, PageHeader, Spinner } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDateTime, label } from "@/lib/format";

interface Note {
  id: number;
  kind: string;
  recipient: string;
  subject: string;
  body: string;
  status: "sent" | "failed" | "skipped";
  error: string;
  created_at: string;
}

const TONE = {
  sent: "bg-mint-50 text-mint-700 ring-mint-500/20",
  failed: "bg-recall-50 text-recall-700 ring-recall-500/20",
  skipped: "",
};

export default function NotificationsPage() {
  const { company } = useSession();
  const { data } = useApi<Note[]>("/api/notifications");
  const [open, setOpen] = useState<Note | null>(null);
  return (
    <>
      <PageHeader title="Email log" subtitle="Refill reminders to customers, the morning summary and online medicine requests." />
      <div className="panel">
        {!data ? <Spinner /> : data.length === 0 ? <EmptyState icon={<Bell className="size-5" />} title="No emails yet" /> : (
          <ul className="divide-y divide-foil-100">
            {data.map((n) => (
              <li key={n.id}>
                <button onClick={() => setOpen(n)} className="flex w-full flex-wrap items-center gap-3 px-5 py-3 text-left text-sm hover:bg-foil-50">
                  <Badge className={TONE[n.status]}>{n.status}</Badge>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{n.subject}</span>
                    <span className="text-xs text-pine-700/60">{label(n.kind)}, to {n.recipient || "nobody"}{n.error && `: ${n.error}`}</span>
                  </span>
                  <span className="text-xs text-pine-700/60">{fmtDateTime(n.created_at, company.timezone)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.subject ?? ""}>
        <pre className="text-sm whitespace-pre-wrap text-pine-800">{open?.body}</pre>
      </Modal>
    </>
  );
}
