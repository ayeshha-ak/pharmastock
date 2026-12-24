import { Check } from "lucide-react";
import Link from "next/link";

import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export const metadata = { title: "Pricing" };

const PLANS = [
  {
    name: "Counter",
    price: "PKR 2,500",
    who: "One shop, up to 3 users",
    items: ["Billing by box, strip or tablet", "Batches, expiry and FEFO", "Purchases with bonus costing", "Short book and order list", "Daily cash close"],
  },
  {
    name: "Pharmacy",
    price: "PKR 4,500",
    who: "One shop, unlimited users",
    items: ["Everything in Counter", "Return claims to distributors", "Controlled medicines register", "Blind cycle counts", "Udhaar accounts and refill reminders", "Public medicine-check page"],
    featured: true,
  },
  {
    name: "Chain",
    price: "Talk to us",
    who: "Several branches",
    items: ["Everything in Pharmacy", "One login per branch", "Setup and catalogue import", "Priority support"],
  },
];

export default function Pricing() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-6xl px-5 py-20">
        <h1 className="max-w-2xl font-display text-5xl leading-tight font-semibold tracking-tight text-pine-900">
          Priced per shop, per month. Less than one expired carton.
        </h1>
        <p className="mt-4 max-w-xl text-pine-800/80">
          Example prices for this portfolio project. There is no payment step; every feature is open in the demo.
        </p>
        <div className="mt-12 grid gap-5 lg:grid-cols-3">
          {PLANS.map((p) => (
            <div key={p.name} className={p.featured ? "rounded-2xl bg-pine-900 p-7 text-white" : "panel p-7"}>
              <p className="font-display text-2xl font-semibold">{p.name}</p>
              <p className={p.featured ? "text-sm text-pine-200" : "text-sm text-pine-700/70"}>{p.who}</p>
              <p className="mt-6 font-display text-4xl font-semibold tabular-nums">{p.price}</p>
              {p.price.startsWith("PKR") && <p className={p.featured ? "text-sm text-pine-200" : "text-sm text-pine-700/70"}>a month</p>}
              <ul className="mt-6 space-y-2.5 text-sm">
                {p.items.map((i) => (
                  <li key={i} className="flex gap-2">
                    <Check className={p.featured ? "size-4 shrink-0 text-mint-300" : "size-4 shrink-0 text-mint-600"} aria-hidden />
                    {i}
                  </li>
                ))}
              </ul>
              <Link
                href="/register"
                className={
                  p.featured
                    ? "mt-8 block rounded-xl bg-mint-500 px-4 py-3 text-center font-medium text-white hover:bg-mint-400"
                    : "mt-8 block rounded-xl px-4 py-3 text-center font-medium text-pine-900 ring-1 ring-foil-300 hover:bg-foil-50"
                }
              >
                Set up your pharmacy
              </Link>
            </div>
          ))}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
