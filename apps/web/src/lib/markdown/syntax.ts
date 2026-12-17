/**
 * Obsidian syntax rules shared with the backend parser (apps/api/app/markdown): tags,
 * wikilinks and heading anchors. Both sides are tested against
 * packages/markdown-spec/fixtures, so the preview shows what the index understands.
 */

/** `[\w/-]+` in Python (Unicode letters, digits, `_`), plus `/` and `-`. */
export const TAG_BODY = /[\p{L}\p{N}_/-]+/uy;
const TAG_VALID = /^[\p{L}\p{N}_/-]+$/u;
const DIGITISH = /^[\p{N}/_-]*$/u;

/** The tag as written (without `#`), or null when it is not a valid tag (§6.6). */
export function cleanTag(raw: string): string | null {
  let text = raw.normalize("NFC").trim();
  while (text.startsWith("#")) text = text.slice(1);
  text = text.trim().replace(/^\/+|\/+$/g, "");
  if (!text || !TAG_VALID.test(text)) return null;
  if (DIGITISH.test(text)) return null;
  if (text.includes("//")) return null;
  return text;
}

/** Case-insensitive key of a tag (the backend casefolds; lower-casing is close enough). */
export function tagKey(tag: string): string {
  return tag.normalize("NFC").toLowerCase();
}

export interface WikiTarget {
  target: string;
  fragment: string | null;
  display: string | null;
}

/** `Folder/Note#Heading|Display` → target, fragment and display text. */
export function splitWikilink(inner: string): WikiTarget {
  const bar = inner.indexOf("|");
  const head = bar === -1 ? inner : inner.slice(0, bar);
  const display = bar === -1 ? null : inner.slice(bar + 1).trim() || null;
  const hash = head.indexOf("#");
  const target = (hash === -1 ? head : head.slice(0, hash)).trim().normalize("NFC");
  const fragment = hash === -1 ? null : head.slice(hash + 1).trim() || null;
  return { target, fragment, display };
}

/** `[[Note]]` and `[[Note.md]]` point at notes; `[[image.png]]` points at an attachment. */
export function isNoteTarget(target: string): boolean {
  const name = target.split("/").at(-1) ?? target;
  const dot = name.lastIndexOf(".");
  return dot <= 0 || name.slice(dot).toLowerCase() === ".md";
}

const ANCHOR_DROP = /[^\p{L}\p{N}_\- ]/gu;

/** Heading anchor: casefolded, punctuation removed, whitespace runs become `-`. */
export function headingAnchor(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(ANCHOR_DROP, "").trim().replace(/\s+/g, "-");
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"]);

export function isImagePath(path: string): boolean {
  const name = path.split(/[?#]/)[0] ?? path;
  const extension = name.split(".").at(-1)?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.has(extension);
}
