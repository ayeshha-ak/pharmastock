"use client";

import clsx from "clsx";
import {
  BarChart3,
  Bell,
  BookOpen,
  ClipboardCheck,
  ClipboardList,
  ExternalLink,
  FileClock,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  PackageOpen,
  Pill,
  Receipt,
  ScanLine,
  ScrollText,
  Settings,
  ShieldCheck,
  Sun,
  Truck,
  UserCog,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { Logo } from "@/components/logo";
import { useTheme, useToast } from "@/components/providers";
import { SessionProvider } from "@/components/session";
import { Spinner } from "@/components/ui";
import { post, useApi } from "@/lib/api";
import { ROLE_LABEL } from "@/lib/format";
import { syncBills, useOfflineQueue } from "@/lib/offline";
import type { Me, Role } from "@/lib/types";

const COUNTER: Role[] = ["owner", "pharmacist", "cashier"];
const STOCK: Role[] = ["owner", "pharmacist", "storekeeper"];
const CLINICAL: Role[] = ["owner", "pharmacist"];

type Item = { href: string; label: string; icon: ReactNode; roles?: Role[] };
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "",
    items: [
      { href: "/app", label: "Today", icon: <LayoutDashboard className="size-4" /> },
      { href: "/app/counter", label: "Counter", icon: <ScanLine className="size-4" />, roles: COUNTER },
    ],
  },
  {
    title: "Sales",
    items: [
      { href: "/app/sales", label: "Bills", icon: <Receipt className="size-4" />, roles: COUNTER },
      { href: "/app/customers", label: "Customers and udhaar", icon: <Users className="size-4" />, roles: COUNTER },
      { href: "/app/short-book", label: "Short book", icon: <BookOpen className="size-4" /> },
    ],
  },
  {
    title: "Stock",
    items: [
      { href: "/app/products", label: "Medicines", icon: <Pill className="size-4" /> },
      { href: "/app/purchases", label: "Deliveries", icon: <PackageOpen className="size-4" />, roles: STOCK },
      { href: "/app/orders", label: "Order list", icon: <ClipboardList className="size-4" />, roles: STOCK },
      { href: "/app/expiry", label: "Expiry and returns", icon: <FileClock className="size-4" />, roles: STOCK },
      { href: "/app/counts", label: "Stock counts", icon: <ClipboardCheck className="size-4" />, roles: STOCK },
      { href: "/app/suppliers", label: "Distributors", icon: <Truck className="size-4" />, roles: STOCK },
    ],
  },
  {
    title: "Shop",
    items: [
      { href: "/app/cash", label: "Cash and expenses", icon: <Wallet className="size-4" />, roles: COUNTER },
      { href: "/app/compliance", label: "Register and fridge", icon: <ShieldCheck className="size-4" /> },
      { href: "/app/reports", label: "Reports", icon: <BarChart3 className="size-4" />, roles: CLINICAL },
      { href: "/app/staff", label: "Users", icon: <UserCog className="size-4" />, roles: ["owner"] },
      { href: "/app/notifications", label: "Email log", icon: <Bell className="size-4" />, roles: CLINICAL },
      { href: "/app/audit", label: "Audit log", icon: <ScrollText className="size-4" />, roles: ["owner"] },
      { href: "/app/settings", label: "Settings", icon: <Settings className="size-4" /> },
    ],
  },
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const { data, error, mutate } = useApi<Me>("/api/auth/me", { shouldRetryOnError: false });
  const { online, bills, refresh } = useOfflineQueue();

  useEffect(() => {
    if (error?.status === 401) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [error, router, pathname]);
  useEffect(() => setOpen(false), [pathname]);

  if (!data) return <Spinner label={error ? "Redirecting to sign in" : "Opening the pharmacy"} />;

  const role = data.user.role;
  const isActive = (href: string) => (href === "/app" ? pathname === "/app" : pathname.startsWith(href));
  const pending = bills.filter((b) => !b.error).length;
  const failed = bills.filter((b) => b.error).length;

  async function signOut() {
    await post("/api/auth/logout");
    router.replace("/login");
  }

  async function syncNow() {
    const r = await syncBills();
    refresh();
    if (r) toast(`${r.sent} offline bill${r.sent === 1 ? "" : "s"} uploaded${r.review ? `, ${r.review} need a stock check` : ""}`);
    else toast("Still offline. Bills are safe on this computer.", "error");
  }

  const sidebar = (
    <div className="flex h-full flex-col text-pine-100">
      <div className="flex items-center justify-between px-5 py-5">
        <Link href="/app" aria-label="PharmaStock home">
          <Logo light />
        </Link>
        <button className="rounded-lg p-1 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
          <X className="size-5" />
        </button>
      </div>
      <div className="mx-4 mb-3 border-l-2 border-mint-400 pl-3">
        <p className="truncate text-sm font-medium text-white">{data.company.name}</p>
        <p className="text-xs text-pine-300">{data.company.city || data.company.timezone}</p>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
        {GROUPS.map((g) => {
          const items = g.items.filter((i) => !i.roles || i.roles.includes(role));
          if (!items.length) return null;
          return (
            <div key={g.title || "main"} className="mt-3">
              {g.title && <p className="px-3 pb-1 text-xs text-pine-400">{g.title}</p>}
              {items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={clsx(
                    "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition",
                    isActive(item.href) ? "bg-white/10 font-medium text-white" : "text-pine-200 hover:bg-white/5 hover:text-white",
                  )}
                >
                  <span className={isActive(item.href) ? "text-mint-300" : ""}>{item.icon}</span>
                  {item.label}
                </Link>
              ))}
            </div>
          );
        })}
        {data.company.public_page_enabled && (
          <a
            href={`/p/${data.company.slug}`}
            target="_blank"
            rel="noreferrer"
            className="mt-4 flex items-center justify-between rounded-lg px-3 py-2 text-sm text-pine-300 hover:bg-white/5 hover:text-white"
          >
            Public medicine page
            <ExternalLink className="size-3.5" />
          </a>
        )}
      </nav>
      <div className="border-t border-white/10 px-4 py-3">
        <button
          onClick={syncNow}
          className={clsx(
            "mb-3 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs",
            online ? "text-pine-300 hover:bg-white/5" : "bg-amber-450/15 text-amber-200",
          )}
          title="Bills saved on this computer while offline"
        >
          {online ? <Wifi className="size-3.5 text-mint-300" /> : <WifiOff className="size-3.5" />}
          {online ? "Online" : "Offline: bills save on this computer"}
          {pending > 0 && <span className="ml-auto rounded-full bg-amber-450 px-1.5 text-[11px] font-medium text-pine-950">{pending} to upload</span>}
          {failed > 0 && <span className="ml-auto rounded-full bg-recall-500 px-1.5 text-[11px] font-medium text-white">{failed} failed</span>}
        </button>
        <div className="flex items-center gap-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-full bg-mint-500 text-sm font-semibold text-pine-950">
            {data.user.full_name
              .split(" ")
              .map((p) => p[0])
              .slice(0, 2)
              .join("")}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{data.user.full_name}</p>
            <p className="text-xs text-pine-300">{ROLE_LABEL[role]}</p>
          </div>
          <button onClick={toggle} className="rounded-lg p-2 text-pine-300 hover:bg-white/10 hover:text-white" aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}>
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          <button onClick={signOut} className="rounded-lg p-2 text-pine-300 hover:bg-white/10 hover:text-white" aria-label="Sign out">
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <SessionProvider value={{ ...data, refresh: () => mutate() }}>
      <div className="min-h-screen lg:pl-64">
        <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 bg-pine-900 lg:block dark:bg-[#071a16]">{sidebar}</aside>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-pine-950/50" onClick={() => setOpen(false)} />
            <aside className="absolute inset-y-0 left-0 w-72 bg-pine-900 shadow-xl">{sidebar}</aside>
          </div>
        )}
        <header className="no-print sticky top-0 z-20 flex items-center justify-between border-b border-foil-200 bg-paper/90 px-4 py-3 backdrop-blur lg:hidden dark:border-white/10 dark:bg-[#0a1a17]/90">
          <button onClick={() => setOpen(true)} className="rounded-lg p-2 hover:bg-pine-900/5" aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <Logo />
          {!online ? <WifiOff className="size-5 text-amber-450" aria-label="Offline" /> : <Package className="size-5 text-transparent" aria-hidden />}
        </header>
        <main id="main" className="mx-auto max-w-[1360px] px-4 py-7 sm:px-6 lg:px-9">
          {children}
        </main>
      </div>
    </SessionProvider>
  );
}
