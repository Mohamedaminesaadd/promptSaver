/** Where to send the user to sign in, remembering where they were. */
export function loginPath(next: string, reason?: "expired"): string {
  const params = new URLSearchParams();
  if (next && next !== "/") params.set("next", next);
  if (reason) params.set("reason", reason);
  const query = params.toString();
  return query ? `/login?${query}` : "/login";
}

/** A path inside the app (never another origin) to continue to after signing in. */
export function safeNextPath(raw: string | null): string {
  if (!raw?.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (raw.startsWith("/login") || raw.startsWith("/setup")) return "/";
  return raw;
}
