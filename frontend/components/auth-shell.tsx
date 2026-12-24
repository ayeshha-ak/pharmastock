import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/logo";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-pine-900 p-12 text-white lg:flex">
        <Link href="/" className="relative">
          <Logo light />
        </Link>
        <div className="relative">
          <div className="stamp inline-flex gap-4 rounded-md border border-white/15 px-3 py-1.5 text-xs text-pine-200">
            <span>B.No PX4521A</span>
            <span>EXP 03/27</span>
          </div>
          <p className="mt-6 max-w-md font-display text-[2.1rem] leading-[1.15] font-semibold tracking-tight">
            Every strip sold from the right batch, every return sent before the deadline.
          </p>
        </div>
        <p className="relative max-w-sm text-sm text-pine-200">
          Counter, purchases, expiry, short book and the night&apos;s cash close in one place.
        </p>
      </div>
      <main id="main" className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-10 inline-block lg:hidden">
            <Logo />
          </Link>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-pine-900">{title}</h1>
          <p className="mt-2 mb-8 text-sm text-pine-700/80">{subtitle}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
