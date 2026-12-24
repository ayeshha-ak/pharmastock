"use client";

import { useCallback, useEffect, useState } from "react";

import { post } from "./api";

/**
 * Bills made while the internet is down are kept in this browser and sent when it comes back.
 * Each bill has a client_ref, so sending one twice is harmless: the server keeps the first.
 */
export interface QueuedBill {
  client_ref: string;
  lines: { product_id: number; quantity: number; unit: string; discount_percent: number }[];
  payment_method: string;
  tendered: number;
  customer_id: number | null;
  patient_name: string;
  doctor_name: string;
  prescription_ref: string;
  sold_at: string;
  offline: true;
  total_preview: number;
  error?: string;
}

const KEY = "ps-offline-bills";
const EVENT = "ps-offline-change";

function read(): QueuedBill[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as QueuedBill[];
  } catch {
    return [];
  }
}

function write(bills: QueuedBill[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(bills));
  } catch {
    // Storage full or blocked: the bill stays in memory for this tab only.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function queueBill(bill: QueuedBill) {
  write([...read(), bill]);
}

export interface SyncResult {
  sent: number;
  failed: number;
  review: number;
}

let syncing = false;

export async function syncBills(): Promise<SyncResult | null> {
  const bills = read().filter((b) => !b.error);
  if (!bills.length || syncing) return null;
  syncing = true;
  try {
    const { results } = await post<{ results: { client_ref: string; ok: boolean; error?: string; needs_review?: boolean }[] }>(
      "/api/sales/sync",
      { sales: bills.map(({ total_preview, error, ...rest }) => rest) },
    );
    const byRef = new Map(results.map((r) => [r.client_ref, r]));
    const left = read()
      .map((b) => {
        const r = byRef.get(b.client_ref);
        if (!r) return b;
        return r.ok ? null : { ...b, error: r.error ?? "rejected" };
      })
      .filter(Boolean) as QueuedBill[];
    write(left);
    return {
      sent: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      review: results.filter((r) => r.needs_review).length,
    };
  } catch {
    return null; // still offline; try again later
  } finally {
    syncing = false;
  }
}

export function discardBill(ref: string) {
  write(read().filter((b) => b.client_ref !== ref));
}

/** Online status plus the queue, kept in sync across components and tabs. */
export function useOfflineQueue() {
  const [online, setOnline] = useState(true);
  const [bills, setBills] = useState<QueuedBill[]>([]);

  const refresh = useCallback(() => setBills(read()), []);

  useEffect(() => {
    refresh();
    setOnline(navigator.onLine);
    const goOnline = () => {
      setOnline(true);
      syncBills().then(refresh);
    };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    window.addEventListener(EVENT, refresh);
    window.addEventListener("storage", refresh);
    const timer = setInterval(() => {
      if (navigator.onLine) syncBills().then(refresh);
    }, 30_000);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener(EVENT, refresh);
      window.removeEventListener("storage", refresh);
      clearInterval(timer);
    };
  }, [refresh]);

  return { online, bills, refresh };
}
