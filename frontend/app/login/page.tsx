"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { AuthShell } from "@/components/auth-shell";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { post } from "@/lib/api";

const DEMO = [
  { label: "Owner", email: "owner@example.com", note: "Everything, including profit" },
  { label: "Pharmacist", email: "pharmacist@example.com", note: "Controlled sales, counts, register" },
  { label: "Counter", email: "counter@example.com", note: "Billing only, no costs" },
  { label: "Store", email: "store@example.com", note: "Deliveries, claims, counts" },
];

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const showDemo = params.get("demo") === "1";
  const next = params.get("next");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function signIn(e?: React.FormEvent, creds?: { email: string; password: string }) {
    e?.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await post("/api/auth/login", creds ?? { email, password });
      // Only follow same-site paths, never a full URL from the query string.
      router.replace(next && next.startsWith("/app") ? next : "/app");
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle={
        <>
          New here?{" "}
          <Link href="/register" className="font-medium text-mint-700 hover:underline">
            Set up your pharmacy
          </Link>
        </>
      }
    >
      {showDemo && (
        <div className="mb-8">
          <p className="text-sm font-medium text-pine-900">Green Crescent Pharmacy (demo)</p>
          <p className="mb-3 text-xs text-pine-700/80">Made-up data. Each role sees a different app.</p>
          <div className="grid grid-cols-2 gap-2">
            {DEMO.map((d) => (
              <button
                key={d.email}
                type="button"
                disabled={loading}
                onClick={() => signIn(undefined, { email: d.email, password: "demo12345" })}
                className="rounded-xl border border-foil-300 bg-white p-3 text-left transition hover:border-mint-500 hover:bg-mint-50 disabled:opacity-50"
              >
                <span className="block text-sm font-medium text-pine-900">{d.label}</span>
                <span className="block text-xs text-pine-700/70">{d.note}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <form onSubmit={signIn} className="space-y-4">
        <Field label="Email">{(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Password">
          {(id) => <Input id={id} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <ErrorNote message={error} />
        <Button type="submit" loading={loading} className="w-full" size="lg">
          Sign in
        </Button>
      </form>
      {!showDemo && (
        <p className="mt-6 text-center text-sm text-pine-700/80">
          Just looking?{" "}
          <Link href="/login?demo=1" className="font-medium text-mint-700 hover:underline">
            Use the demo pharmacy
          </Link>
        </p>
      )}
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
