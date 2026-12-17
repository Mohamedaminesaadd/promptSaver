import { splitFrontmatter } from "@/lib/markdown/frontmatter";

/** Characters that break file names on some systems or wikilinks in Obsidian. */
const UNSAFE = /[\\/:*?"<>|#^[\]\p{Cc}]/gu;

/** A file name (without extension) made from a title; null when nothing usable is left. */
export function safeFileName(title: string): string | null {
  const name = title
    .replace(UNSAFE, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "")
    .slice(0, 180);
  return /[\p{L}\p{N}]/u.test(name) ? name : null;
}

/** `folder/Old.md` renamed to the title, in the same folder. */
export function renamedPath(path: string, title: string): string | null {
  const name = safeFileName(title);
  if (name === null) return null;
  const slash = path.lastIndexOf("/");
  const folder = slash === -1 ? "" : path.slice(0, slash + 1);
  return `${folder}${name}.md`;
}

function stamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}${pad(date.getMinutes())}`;
}

/** `folder/Note.md` → `folder/Note (conflict 2026-12-16 1412).md`. */
export function conflictCopyPath(path: string, date: Date): string {
  const base = path.replace(/\.md$/i, "");
  return `${base} (conflict ${stamp(date)}).md`;
}

/**
 * The text without its frontmatter `id:` line, so a copy gets its own id (two files with
 * the same id would be one note to the index). Everything else stays byte for byte.
 */
export function withoutId(text: string): string {
  const { yaml, bodyStart } = splitFrontmatter(text);
  if (yaml === null) return text;
  const head = text.slice(0, bodyStart);
  const cleaned = head.replace(/^id:[^\n]*\n/m, "");
  return cleaned + text.slice(bodyStart);
}
