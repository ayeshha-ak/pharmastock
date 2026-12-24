import Link from "next/link";

import { Logo } from "@/components/logo";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-foil-200/70 bg-paper/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Link href="/" aria-label="PharmaStock home">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-7 text-sm text-pine-800 md:flex" aria-label="Site">
          <Link href="/#counter" className="hover:text-mint-700">Counter</Link>
          <Link href="/#expiry" className="hover:text-mint-700">Expiry</Link>
          <Link href="/#day" className="hover:text-mint-700">A day with it</Link>
          <Link href="/pricing" className="hover:text-mint-700">Pricing</Link>
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/login" className="hidden rounded-lg px-3 py-2 text-sm font-medium text-pine-800 hover:bg-pine-900/5 sm:block">
            Sign in
          </Link>
          <Link href="/login?demo=1" className="rounded-lg bg-pine-900 px-4 py-2 text-sm font-medium text-white hover:bg-pine-800">
            Open the demo
          </Link>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-foil-200 bg-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 sm:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-pine-700/80">
            Stock, expiry and counter sales for independent pharmacies. A portfolio project by Ayesha Kanwal; the demo
            pharmacy, its staff, distributors and brands are made up.
          </p>
        </div>
        <div className="text-sm">
          <p className="font-medium text-pine-900">Product</p>
          <ul className="mt-3 space-y-2 text-pine-700/80">
            <li><Link href="/#counter" className="hover:text-mint-700">Counter screen</Link></li>
            <li><Link href="/#expiry" className="hover:text-mint-700">Expiry and returns</Link></li>
            <li><Link href="/pricing" className="hover:text-mint-700">Pricing</Link></li>
          </ul>
        </div>
        <div className="text-sm">
          <p className="font-medium text-pine-900">Try it</p>
          <ul className="mt-3 space-y-2 text-pine-700/80">
            <li><Link href="/login?demo=1" className="hover:text-mint-700">Demo pharmacy</Link></li>
            <li><Link href="/p/green-crescent" className="hover:text-mint-700">A pharmacy&apos;s public page</Link></li>
            <li><Link href="/register" className="hover:text-mint-700">Create your pharmacy</Link></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
