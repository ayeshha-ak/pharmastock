"use client";

import { PurchaseEditor } from "@/components/purchase-editor";
import { PageHeader } from "@/components/ui";

export default function NewPurchase() {
  return (
    <>
      <PageHeader title="Receive a delivery" subtitle="Copy each line from the distributor's invoice. Bonus packs and discounts are spread over every unit, so the cost per tablet is real." />
      <PurchaseEditor />
    </>
  );
}
