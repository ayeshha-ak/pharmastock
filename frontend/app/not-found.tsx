import Link from "next/link";

import { Logo } from "@/components/logo";

export default function NotFound() {
  return (
    <main id="main" className="grid min-h-screen place-items-center px-5">
      <div className="text-center">
        <Logo className="justify-center" />
        <p className="stamp mt-10 text-sm text-recall-600">EXP 00/00</p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-pine-900">This page isn&apos;t on the shelf</h1>
        <p className="mt-3 text-pine-700/80">The link may be old or mistyped.</p>
        <Link href="/" className="mt-8 inline-block rounded-xl bg-pine-900 px-5 py-3 text-sm font-medium text-white">
          Back to the start
        </Link>
      </div>
    </main>
  );
}
