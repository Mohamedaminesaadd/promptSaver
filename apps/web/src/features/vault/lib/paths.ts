/** Folder part of a vault path (`a/b/c.md` → `a/b`, `c.md` → ``). */
export function parentPath(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

/** Last segment of a vault path. */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function joinPath(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name;
}

/** True when `path` is `folder` itself or inside it. */
export function isWithin(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

/** Every ancestor folder of a path, outermost first (`a/b/c.md` → [`a`, `a/b`]). */
export function ancestors(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

/** A folder or file name the server accepts and Obsidian can link to. */
export function validateName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a name.";
  if (/[\\/]/.test(trimmed)) return "Names cannot contain / or \\.";
  if (/[:*?"<>|#^[\]]/.test(trimmed)) return 'Names cannot contain : * ? " < > | # ^ [ or ].';
  if (trimmed.startsWith(".")) return "Names cannot start with a dot.";
  if (/[. ]$/.test(trimmed)) return "Names cannot end with a dot or a space.";
  if (trimmed.length > 200) return "Use at most 200 characters.";
  return null;
}
