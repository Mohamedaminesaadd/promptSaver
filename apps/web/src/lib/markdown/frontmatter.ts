/**
 * Frontmatter boundaries, as the backend finds them (apps/api/app/markdown/frontmatter.py):
 * the file starts with a `---` line and the block closes on `---` or `...`. The browser
 * never parses or rewrites YAML: properties change through the metadata PATCH endpoint.
 */

export interface FrontmatterSplit {
  /** The YAML text between the fences, or null without frontmatter. */
  yaml: string | null;
  /** Character offset where the body starts. */
  bodyStart: number;
  body: string;
}

const OPEN = /^---[ \t]*\r?\n/;
const CLOSE = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m;

export function splitFrontmatter(text: string): FrontmatterSplit {
  const source = text.startsWith("﻿") ? text.slice(1) : text;
  const offset = text.length - source.length;
  const open = OPEN.exec(source);
  if (!open) return { yaml: null, bodyStart: offset, body: source };
  const rest = source.slice(open[0].length);
  const close = CLOSE.exec(rest);
  if (!close) return { yaml: null, bodyStart: offset, body: source };
  const yaml = rest.slice(0, close.index);
  const bodyStart = offset + open[0].length + close.index + close[0].length;
  return { yaml, bodyStart, body: text.slice(bodyStart) };
}

const WORD = /[\p{L}\p{N}_]+(?:['’-][\p{L}\p{N}_]+)*/gu;
export const READING_WPM = 220;

/** Words in a Markdown body (the backend counts the same way, on plain text). */
export function countWords(body: string): number {
  const plain = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(
      /!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g,
      (_match, target: string, label?: string) => label ?? target,
    )
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*~`|]/g, " ");
  return plain.match(WORD)?.length ?? 0;
}

/** Reading time in whole minutes at 220 words per minute (at least 1 for any text). */
export function readingMinutes(words: number): number {
  return words === 0 ? 0 : Math.max(1, Math.round(words / READING_WPM));
}
