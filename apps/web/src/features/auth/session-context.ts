import { createContext, use } from "react";

import type { MeResponse } from "@/types/api";

export const SessionContext = createContext<MeResponse | null>(null);

/** The signed-in account. Only available below <RequireAuth>. */
export function useSession(): MeResponse {
  const session = use(SessionContext);
  if (!session) throw new Error("useSession() needs a signed-in session (RequireAuth).");
  return session;
}

/** The signed-in account, or null outside the authenticated app (tests, auth pages). */
export function useOptionalSession(): MeResponse | null {
  return use(SessionContext);
}
