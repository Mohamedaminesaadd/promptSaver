/** In-app URLs for vault objects, built in one place. */
export const notePath = (id: string, fragment?: string | null): string =>
  `/vault/notes/${encodeURIComponent(id)}${fragment ? `#${encodeURIComponent(fragment)}` : ""}`;

export const promptPath = (id: string): string => `/prompts/${encodeURIComponent(id)}`;

/** Resolves a wikilink target on the server, then opens what it points to. */
export const openLinkPath = (link: string, from?: string): string => {
  const params = new URLSearchParams({ link });
  if (from) params.set("from", from);
  return `/vault/open?${params.toString()}`;
};
