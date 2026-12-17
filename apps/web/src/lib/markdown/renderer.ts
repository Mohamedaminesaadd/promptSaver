import MarkdownIt from "markdown-it";
import type { MarkdownIt as Md, StateCore, StateInline, Token } from "markdown-it";
import footnote from "markdown-it-footnote";

import {
  cleanTag,
  headingAnchor,
  isImagePath,
  isNoteTarget,
  splitWikilink,
  TAG_BODY,
} from "./syntax";

/**
 * The one Markdown renderer of the web app (ARCHITECTURE.md §5.4). It follows the backend
 * parser (apps/api/app/markdown/inline.py): CommonMark with tables, strikethrough and
 * footnotes, plus Obsidian wikilinks, embeds and inline tags. Additions for display only:
 * task-list checkboxes, callouts (`> [!note] Title`) and heading anchors.
 *
 * Raw HTML is never rendered (`html: false`): it shows as text. The output still goes
 * through DOMPurify (`sanitize.ts`) before it reaches the DOM.
 */

function wikilinkRule(state: StateInline, silent: boolean): boolean {
  const { src, pos } = state;
  const embed = src.startsWith("![[", pos);
  if (!embed && !src.startsWith("[[", pos)) return false;
  const start = pos + (embed ? 3 : 2);
  const end = src.indexOf("]]", start);
  if (end === -1) return false;
  const inner = src.slice(start, end);
  if (!inner.trim() || inner.includes("\n") || inner.includes("[[")) return false;
  if (!silent) {
    const token = state.push(embed ? "embed" : "wikilink", "", 0);
    token.content = inner;
  }
  state.pos = end + 2;
  return true;
}

function tagRule(state: StateInline, silent: boolean): boolean {
  const { src, pos } = state;
  if (src[pos] !== "#") return false;
  if (pos > 0 && !/\s/.test(src[pos - 1] ?? "")) return false;
  TAG_BODY.lastIndex = pos + 1;
  const match = TAG_BODY.exec(src);
  if (!match) return false;
  const raw = match[0].replace(/\/+$/, "");
  const tag = cleanTag(raw);
  if (tag === null) return false;
  if (!silent) {
    const token = state.push("tag", "", 0);
    token.content = tag;
  }
  state.pos = pos + 1 + raw.length;
  return true;
}

const TASK = /^\[( |x|X)\]\s+/;

/** `- [ ] item` and `- [x] item`: a read-only checkbox in the preview. */
function taskListRule(state: StateCore): void {
  const tokens = state.tokens;
  for (let index = 2; index < tokens.length; index += 1) {
    const inline = tokens[index];
    const paragraph = tokens[index - 1];
    const item = tokens[index - 2];
    if (
      inline?.type !== "inline" ||
      paragraph?.type !== "paragraph_open" ||
      item?.type !== "list_item_open"
    ) {
      continue;
    }
    const match = TASK.exec(inline.content);
    const first = inline.children?.[0];
    if (!match || first?.type !== "text") continue;
    const checked = match[1] !== " ";
    first.content = first.content.replace(TASK, "");
    inline.content = inline.content.replace(TASK, "");
    const box = new state.Token("task_checkbox", "", 0);
    box.meta = { checked };
    inline.children?.unshift(box);
    item.attrJoin("class", "md-task");
    if (checked) item.attrJoin("class", "md-task-done");
    // Mark the list too, so CSS can drop its bullets.
    for (let back = index - 3; back >= 0; back -= 1) {
      const candidate = tokens[back];
      if (candidate?.level === item.level - 1 && candidate.type.endsWith("_list_open")) {
        candidate.attrJoin("class", "md-task-list");
        break;
      }
    }
  }
}

const CALLOUT = /^\[!([A-Za-z][\w-]*)\]([+-]?)[ \t]*(.*)$/;
const CALLOUT_KINDS = new Set([
  "note",
  "info",
  "tip",
  "success",
  "question",
  "warning",
  "danger",
  "error",
  "bug",
  "example",
  "quote",
  "abstract",
  "summary",
  "todo",
]);

/** `> [!warning] Title` turns the blockquote into a labelled callout. */
function calloutRule(state: StateCore): void {
  const tokens = state.tokens;
  for (let index = 0; index < tokens.length; index += 1) {
    const open = tokens[index];
    if (open?.type !== "blockquote_open") continue;
    const inline = tokens[index + 2];
    if (tokens[index + 1]?.type !== "paragraph_open" || inline?.type !== "inline") continue;
    const firstLine = inline.content.split("\n", 1)[0] ?? "";
    const match = CALLOUT.exec(firstLine);
    if (!match) continue;
    const kind = (match[1] ?? "note").toLowerCase();
    const safeKind = CALLOUT_KINDS.has(kind) ? kind : "note";
    const title = (match[3] ?? "").trim() || kind.charAt(0).toUpperCase() + kind.slice(1);
    open.attrJoin("class", `md-callout md-callout-${safeKind}`);
    open.attrSet("data-callout", safeKind);
    open.meta = { calloutTitle: title };
    // Drop the marker line from the paragraph.
    const rest = inline.content.slice(firstLine.length).replace(/^\n/, "");
    inline.content = rest;
    const children = inline.children ?? [];
    const breakAt = children.findIndex(
      (child) => child.type === "softbreak" || child.type === "hardbreak",
    );
    inline.children = breakAt === -1 ? [] : children.slice(breakAt + 1);
  }
}

/** Unique `id` attributes on headings, using the backend's anchor rule. */
function headingAnchorRule(state: StateCore): void {
  const seen = new Map<string, number>();
  const tokens = state.tokens;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token?.type !== "heading_open") continue;
    const inline = tokens[index + 1];
    const text = (inline?.children ?? [])
      .map((child) => (child.type === "tag" ? `#${child.content}` : child.content))
      .join("");
    const base = headingAnchor(text) || "section";
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    token.attrSet("id", count === 0 ? base : `${base}-${String(count)}`);
  }
}

export interface RenderEnv {
  [key: string | symbol]: unknown;
  /** URL of an attachment for an embed target, or null when it does not resolve. */
  resolveAttachment?: (target: string) => string | null;
  /** Id of the note being rendered (wikilinks resolve relative to it). */
  sourceId?: string;
}

function escape(md: Md, value: string): string {
  return md.utils.escapeHtml(value);
}

function wikilinkHref(target: string, fragment: string | null, sourceId?: string): string {
  if (!target && fragment) return `#${headingAnchor(fragment)}`;
  const params = new URLSearchParams({ link: fragment ? `${target}#${fragment}` : target });
  if (sourceId) params.set("from", sourceId);
  return `/vault/open?${params.toString()}`;
}

function installRenderers(md: Md): void {
  const rules = md.renderer.rules;

  rules.wikilink = (tokens: Token[], index: number, _options, env: RenderEnv | undefined) => {
    const { target, fragment, display } = splitWikilink(tokens[index]?.content ?? "");
    const label = display ?? (target ? target.split("/").at(-1) : fragment) ?? "";
    const shown = label + (fragment && !display && target ? ` › ${fragment}` : "");
    const href = wikilinkHref(target, fragment, env?.sourceId);
    return `<a class="md-wikilink" href="${escape(md, href)}" data-wikilink="${escape(md, target)}">${escape(md, shown)}</a>`;
  };

  rules.embed = (tokens: Token[], index: number, _options, env: RenderEnv | undefined) => {
    const { target, fragment, display } = splitWikilink(tokens[index]?.content ?? "");
    if (!isNoteTarget(target) && isImagePath(target)) {
      const src = env?.resolveAttachment?.(target) ?? null;
      if (src) {
        const alt = display && !/^\d+(x\d+)?$/.test(display) ? display : target;
        return `<img class="md-embed-image" src="${escape(md, src)}" alt="${escape(md, alt)}" loading="lazy">`;
      }
      return `<span class="md-embed-missing" data-embed="${escape(md, target)}">Missing image: ${escape(md, target)}</span>`;
    }
    if (!isNoteTarget(target)) {
      const src = env?.resolveAttachment?.(target) ?? null;
      const name = target.split("/").at(-1) ?? target;
      if (src) {
        return `<a class="md-embed-file" href="${escape(md, src)}" data-attachment="${escape(md, target)}">${escape(md, name)}</a>`;
      }
      return `<span class="md-embed-missing" data-embed="${escape(md, target)}">Missing file: ${escape(md, name)}</span>`;
    }
    const href = wikilinkHref(target, fragment, env?.sourceId);
    const label = display ?? target.split("/").at(-1) ?? target;
    return `<a class="md-wikilink md-embed-note" href="${escape(md, href)}" data-wikilink="${escape(md, target)}">${escape(md, label)}</a>`;
  };

  rules.tag = (tokens: Token[], index: number) => {
    const tag = tokens[index]?.content ?? "";
    return `<span class="md-tag" data-tag="${escape(md, tag)}">#${escape(md, tag)}</span>`;
  };

  rules.task_checkbox = (tokens: Token[], index: number) => {
    const checked = (tokens[index]?.meta as { checked?: boolean } | null)?.checked === true;
    return `<input class="md-task-checkbox" type="checkbox" disabled${checked ? " checked" : ""} aria-label="${checked ? "Done" : "To do"}"> `;
  };

  const blockquoteOpen = rules.blockquote_open;
  rules.blockquote_open = (tokens: Token[], index: number, options, env, self) => {
    const token = tokens[index];
    const title = (token?.meta as { calloutTitle?: string } | null)?.calloutTitle;
    const opening = blockquoteOpen
      ? blockquoteOpen(tokens, index, options, env, self)
      : self.renderToken(tokens, index, options);
    if (!title) return opening;
    return `${opening}<p class="md-callout-title">${escape(md, title)}</p>`;
  };

  rules.fence = (tokens: Token[], index: number) => {
    const token = tokens[index];
    const info = (token?.info ?? "").trim().split(/\s+/, 1)[0] ?? "";
    const language = /^[\w+#.-]{1,40}$/.test(info) ? info.toLowerCase() : "";
    const attributes = language
      ? ` class="language-${escape(md, language)}" data-language="${escape(md, language)}"`
      : "";
    return `<pre class="md-code"><code${attributes}>${escape(md, token?.content ?? "")}</code></pre>\n`;
  };

  // Local Markdown links and images point into the vault, not at the web app's URLs.
  const linkOpen = rules.link_open;
  rules.link_open = (tokens: Token[], index: number, options, env: RenderEnv | undefined, self) => {
    const token = tokens[index];
    const href = String(token?.attrGet("href") ?? "");
    if (token && isVaultRelative(href)) {
      token.attrSet("href", wikilinkHref(safeDecode(href), null, env?.sourceId));
      token.attrJoin("class", "md-wikilink");
    }
    return linkOpen
      ? linkOpen(tokens, index, options, env, self)
      : self.renderToken(tokens, index, options);
  };

  const image = rules.image;
  rules.image = (tokens: Token[], index: number, options, env: RenderEnv | undefined, self) => {
    const token = tokens[index];
    const src = String(token?.attrGet("src") ?? "");
    if (token && isVaultRelative(src)) {
      const resolved = env?.resolveAttachment?.(safeDecode(src)) ?? null;
      if (!resolved) {
        return `<span class="md-embed-missing" data-embed="${escape(md, src)}">Missing image: ${escape(md, src)}</span>`;
      }
      token.attrSet("src", resolved);
    }
    return image
      ? image(tokens, index, options, env, self)
      : self.renderToken(tokens, index, options);
  };
  // External links get target and rel in the sanitizer, where every link passes.
}

/** A link or image target inside the vault (no scheme, not `//host`, not `#anchor`). */
function isVaultRelative(href: string): boolean {
  return (
    href !== "" &&
    !href.startsWith("#") &&
    !href.startsWith("//") &&
    !/^[a-z][a-z0-9+.-]*:/i.test(href)
  );
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function createMarkdownRenderer(): Md {
  const md = new MarkdownIt("commonmark", { html: false, linkify: false, breaks: false });
  md.enable(["table", "strikethrough"]);
  md.use(footnote);
  md.inline.ruler.before("link", "wikilink", wikilinkRule);
  md.inline.ruler.before("link", "tag", tagRule);
  md.core.ruler.after("inline", "task_list", taskListRule);
  md.core.ruler.after("task_list", "callout", calloutRule);
  md.core.ruler.after("callout", "heading_anchor", headingAnchorRule);
  installRenderers(md);
  return md;
}

let shared: Md | null = null;

/** Render Markdown to HTML. The result is not sanitized yet: use `renderMarkdownSafe`. */
export function renderMarkdown(source: string, env: RenderEnv = {}): string {
  shared ??= createMarkdownRenderer();
  return shared.render(source, { ...env });
}
