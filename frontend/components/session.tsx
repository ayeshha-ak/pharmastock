"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { Company, Me, Role, User } from "@/lib/types";

const SessionContext = createContext<(Me & { refresh: () => void }) | null>(null);

export function SessionProvider({ value, children }: { value: Me & { refresh: () => void }; children: ReactNode }) {
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): { user: User; company: Company; refresh: () => void; can: (...roles: Role[]) => boolean } {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside the signed-in app");
  return { ...session, can: (...roles: Role[]) => roles.includes(session.user.role) };
}
