import { AlertTriangle, Keyboard, ScanBarcode, WifiOff } from "lucide-react";
import Link from "next/link";

import { BlisterDemo } from "@/components/blister";
import { ExpiryRadar } from "@/components/radar";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

const LEAKS = [
  {
    leak: "A carton expires on the back shelf because nobody noticed the distributor's return window had closed.",
    fix: "Every batch carries its return deadline. The expiry page lists what to send back this week and builds the claim.",
  },
  {
    leak: "The counter sells the new batch first and the old one runs out of date behind it.",
    fix: "Bills always take from the batch that expires first. The salesman never chooses.",
  },
  {
    leak: "A customer asks for a brand you don't have, leaves, and nobody writes it down.",
    fix: "One key adds it to the short book. It goes on the next order, and the customer gets a call when it arrives.",
  },
  {
    leak: "A '10 + 1' scheme and a 5% discount make the real cost of a tablet a guess, so the margin is a guess too.",
    fix: "Purchases spread bonus packs and discounts over every unit, so profit per bill is real.",
  },
  {
    leak: "The drawer is short by Rs 2,000 at night and nobody knows whether it was a refund, an expense or a mistake.",
    fix: "The cash close adds up cash bills, udhaar collected, refunds and petty expenses, then records the difference.",
  },
  {
    leak: "An insulin fridge warmed up during load-shedding and there is no record of when.",
    fix: "Two fridge readings a day, out-of-range readings flagged on the dashboard and kept in the log.",
  },
];

const DAY = [
  { time: "9:00", title: "Morning summary", text: "An email lists batches to return this week, items to order and distributor bills falling due." },
  { time: "11:30", title: "Delivery arrives", text: "Enter batch, expiry, packs and bonus. The real cost per tablet is worked out and waiting customers are flagged." },
  { time: "15:00", title: "Count one rack", text: "The storekeeper counts rack C1 without seeing the expected number. The pharmacist posts the difference." },
  { time: "19:00", title: "Evening rush", text: "Search by brand, salt or barcode, sell by box, strip or tablet, and print an 80 mm receipt." },
  { time: "23:30", title: "Close the drawer", text: "Count the cash. PharmaStock shows what should be there and keeps the difference on record." },
];

const ROLES = [
  { role: "Owner", sees: "Profit, distributor balances, expiry losses, every user's activity and the audit log." },
  { role: "Pharmacist", sees: "Prescription and controlled sales, the register, voids, stock corrections and counts." },
  { role: "Counter", sees: "Search, bills, returns, customers and udhaar. Never cost or profit." },
  { role: "Store", sees: "Deliveries, distributors, claims and blind counts. No sales screen." },
];

export default function Landing() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-14 pb-20 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
            <div>
              <h1 className="font-display text-[clamp(2.6rem,6vw,4.6rem)] leading-[0.98] font-semibold tracking-[-0.03em] text-pine-900">
                Sell the strip that expires first.
              </h1>
              <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-pine-800/85">
                PharmaStock runs the counter, the shelves and the books of an independent pharmacy. It picks the right
                batch on every bill, warns you before a distributor stops taking stock back, and remembers every
                medicine a customer asked for.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link href="/login?demo=1" className="rounded-xl bg-mint-600 px-5 py-3 font-medium text-white hover:bg-mint-700">
                  Open the demo pharmacy
                </Link>
                <Link href="/register" className="rounded-xl px-5 py-3 font-medium text-pine-900 ring-1 ring-foil-300 hover:bg-white">
                  Set up your pharmacy
                </Link>
              </div>
              <p className="mt-6 flex items-center gap-2 text-sm text-pine-700/80">
                <WifiOff className="size-4 text-mint-600" aria-hidden />
                Keeps billing through load-shedding and syncs when the internet is back.
              </p>
            </div>
            <BlisterDemo />
          </div>
          <div className="perforation" aria-hidden />
        </section>

        {/* Leaks */}
        <section className="bg-white">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <h2 className="max-w-2xl font-display text-4xl leading-tight font-semibold tracking-tight text-pine-900">
              Where a pharmacy quietly loses money, and what PharmaStock does about it
            </h2>
            <div className="mt-12 divide-y divide-foil-200 border-y border-foil-200">
              {LEAKS.map((l) => (
                <div key={l.leak} className="grid gap-3 py-6 md:grid-cols-2 md:gap-12">
                  <p className="flex gap-3 text-pine-800/85">
                    <AlertTriangle className="mt-1 size-4 shrink-0 text-recall-500" aria-hidden />
                    {l.leak}
                  </p>
                  <p className="font-medium text-pine-900 md:border-l md:border-mint-500/40 md:pl-6">{l.fix}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Counter */}
        <section id="counter" className="scroll-mt-16">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 lg:grid-cols-[1fr_1.15fr]">
            <div>
              <h2 className="font-display text-4xl leading-tight font-semibold tracking-tight text-pine-900">
                A counter screen made for the evening rush
              </h2>
              <p className="mt-4 max-w-md leading-relaxed text-pine-800/85">
                Type three letters of a brand or a salt, or scan the box. The result shows the rack, what is left in
                boxes and strips, the nearest expiry and cheaper brands of the same salt when the one asked for is out.
              </p>
              <ul className="mt-6 space-y-3 text-sm text-pine-800">
                <li className="flex gap-3"><Keyboard className="size-5 shrink-0 text-mint-600" aria-hidden />F2 to search, Enter to add, F9 to take payment.</li>
                <li className="flex gap-3"><ScanBarcode className="size-5 shrink-0 text-mint-600" aria-hidden />Barcode scanners work as a keyboard, no setup.</li>
                <li className="flex gap-3"><AlertTriangle className="size-5 shrink-0 text-amber-450" aria-hidden />Allergies on the customer&apos;s file and the salt&apos;s caution show before payment.</li>
              </ul>
            </div>
            <CounterMock />
          </div>
        </section>

        {/* Expiry */}
        <section id="expiry" className="scroll-mt-16 bg-pine-900 text-white">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 lg:grid-cols-2">
            <div className="flex justify-center">
              <ExpiryRadar />
            </div>
            <div>
              <h2 className="font-display text-4xl leading-tight font-semibold tracking-tight">
                Expiry is the wrong date to watch
              </h2>
              <p className="mt-4 max-w-lg leading-relaxed text-pine-100/85">
                Distributors stop taking stock back weeks before it expires, and each one has its own rule. PharmaStock
                stores that rule, looks at how fast each medicine actually sells, and works out how much of every batch
                will still be on the shelf when the window closes.
              </p>
              <dl className="mt-8 grid gap-4 sm:grid-cols-3">
                <div className="border-l-2 border-recall-500 pl-3">
                  <dt className="text-sm text-pine-200">Return now</dt>
                  <dd className="mt-1 text-sm">Deadline within 30 days</dd>
                </div>
                <div className="border-l-2 border-amber-450 pl-3">
                  <dt className="text-sm text-pine-200">Push or discount</dt>
                  <dd className="mt-1 text-sm">Won&apos;t sell in time at today&apos;s rate</dd>
                </div>
                <div className="border-l-2 border-mint-400 pl-3">
                  <dt className="text-sm text-pine-200">Fine</dt>
                  <dd className="mt-1 text-sm">Sells out before the deadline</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* Day */}
        <section id="day" className="scroll-mt-16">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <h2 className="font-display text-4xl font-semibold tracking-tight text-pine-900">A day at the pharmacy</h2>
            <ol className="mt-12 grid gap-0 md:grid-cols-5">
              {DAY.map((d) => (
                <li key={d.time} className="relative border-t-2 border-pine-900 pt-5 md:pr-6">
                  <span className="absolute -top-[7px] left-0 size-3 rounded-full bg-mint-500 ring-4 ring-paper" aria-hidden />
                  <p className="stamp text-sm text-mint-700">{d.time}</p>
                  <p className="mt-1 font-display text-lg font-semibold text-pine-900">{d.title}</p>
                  <p className="mt-2 pb-8 text-sm leading-relaxed text-pine-800/80">{d.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Roles */}
        <section className="bg-white">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <h2 className="max-w-xl font-display text-4xl leading-tight font-semibold tracking-tight text-pine-900">
              Everyone at the shop sees what their job needs
            </h2>
            <div className="mt-10 grid gap-px overflow-hidden rounded-2xl bg-foil-200 sm:grid-cols-2 lg:grid-cols-4">
              {ROLES.map((r) => (
                <div key={r.role} className="bg-white p-6">
                  <p className="font-display text-xl font-semibold text-pine-900">{r.role}</p>
                  <p className="mt-2 text-sm leading-relaxed text-pine-800/80">{r.sees}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-6xl px-5 py-20">
          <div className="grid items-center gap-8 rounded-3xl bg-mint-600 p-10 text-white md:grid-cols-[1.4fr_1fr]">
            <div>
              <h2 className="font-display text-3xl font-semibold tracking-tight">Walk around a pharmacy that has been running for three months</h2>
              <p className="mt-3 text-mint-50/90">
                Green Crescent Pharmacy has 72 medicines, 2,800 bills, five distributors, near-expiry batches and an open
                short book. Sign in as the owner, the pharmacist, the counter or the store.
              </p>
            </div>
            <div className="flex md:justify-end">
              <Link href="/login?demo=1" className="rounded-xl bg-white px-6 py-3 font-medium text-pine-900 hover:bg-mint-50">
                Open the demo pharmacy
              </Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

function CounterMock() {
  return (
    <div className="panel overflow-hidden shadow-lift" aria-hidden>
      <div className="flex items-center gap-3 border-b border-foil-200 bg-foil-50 px-4 py-3">
        <div className="flex-1 rounded-lg border border-mint-500 bg-white px-3 py-2 text-sm ring-4 ring-mint-500/15">
          pana<span className="animate-pulse">|</span>
        </div>
        <span className="stamp rounded bg-pine-900 px-2 py-1 text-[11px] text-white">F2</span>
      </div>
      <div className="divide-y divide-foil-100 text-sm">
        {[
          { name: "Paranex 500 mg", salt: "Paracetamol", rack: "A1", stock: "6 box, 4 strip", exp: "03/27", tone: "text-mint-700" },
          { name: "Paranex Syrup 120 mg/5 ml", salt: "Paracetamol", rack: "B1", stock: "38 bottle", exp: "07/27", tone: "text-mint-700" },
        ].map((r) => (
          <div key={r.name} className="flex items-center justify-between px-4 py-3">
            <div>
              <p className="font-medium text-pine-900">{r.name}</p>
              <p className="text-xs text-pine-700/70">{r.salt}, rack {r.rack}</p>
            </div>
            <div className="text-right">
              <p className={`text-sm ${r.tone}`}>{r.stock}</p>
              <p className="stamp text-[11px] text-pine-700/70">EXP {r.exp}</p>
            </div>
          </div>
        ))}
        <div className="flex items-center justify-between bg-recall-50/60 px-4 py-3">
          <div>
            <p className="font-medium text-pine-900">Azitrex 500 mg</p>
            <p className="text-xs text-recall-700">Out of stock. Same salt in stock: Azizen 500 mg, Rs 98 less</p>
          </div>
          <span className="rounded-md bg-white px-2 py-1 text-xs text-pine-800 ring-1 ring-foil-300">Add to short book</span>
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-foil-200 bg-pine-900 px-4 py-3 text-white">
        <span className="text-sm text-pine-200">2 items</span>
        <span className="font-display text-xl font-semibold tabular-nums">PKR 1,140</span>
      </div>
    </div>
  );
}
