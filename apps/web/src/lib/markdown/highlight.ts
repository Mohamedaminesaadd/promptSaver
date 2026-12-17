import type { HLJSApi, LanguageFn } from "highlight.js";

import { sanitizeHighlighted } from "./sanitize";

/**
 * Code highlighting, loaded on demand (ARCHITECTURE.md §5.4): the highlight.js core and
 * each language are separate chunks fetched the first time a code block needs them.
 * Unknown languages stay plain text.
 */

type Loader = () => Promise<{ default: LanguageFn }>;

const LOADERS: Record<string, Loader> = {
  bash: () => import("highlight.js/lib/languages/bash"),
  c: () => import("highlight.js/lib/languages/c"),
  cpp: () => import("highlight.js/lib/languages/cpp"),
  csharp: () => import("highlight.js/lib/languages/csharp"),
  css: () => import("highlight.js/lib/languages/css"),
  diff: () => import("highlight.js/lib/languages/diff"),
  dockerfile: () => import("highlight.js/lib/languages/dockerfile"),
  go: () => import("highlight.js/lib/languages/go"),
  ini: () => import("highlight.js/lib/languages/ini"),
  java: () => import("highlight.js/lib/languages/java"),
  javascript: () => import("highlight.js/lib/languages/javascript"),
  json: () => import("highlight.js/lib/languages/json"),
  kotlin: () => import("highlight.js/lib/languages/kotlin"),
  markdown: () => import("highlight.js/lib/languages/markdown"),
  php: () => import("highlight.js/lib/languages/php"),
  python: () => import("highlight.js/lib/languages/python"),
  ruby: () => import("highlight.js/lib/languages/ruby"),
  rust: () => import("highlight.js/lib/languages/rust"),
  sql: () => import("highlight.js/lib/languages/sql"),
  swift: () => import("highlight.js/lib/languages/swift"),
  typescript: () => import("highlight.js/lib/languages/typescript"),
  xml: () => import("highlight.js/lib/languages/xml"),
  yaml: () => import("highlight.js/lib/languages/yaml"),
};

const ALIASES: Record<string, string> = {
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  "c++": "cpp",
  cs: "csharp",
  "c#": "csharp",
  golang: "go",
  toml: "ini",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  kt: "kotlin",
  md: "markdown",
  py: "python",
  rb: "ruby",
  rs: "rust",
  ts: "typescript",
  tsx: "typescript",
  html: "xml",
  svg: "xml",
  yml: "yaml",
  docker: "dockerfile",
};

export function canonicalLanguage(language: string): string | null {
  const name = language.toLowerCase();
  const canonical = ALIASES[name] ?? name;
  return canonical in LOADERS ? canonical : null;
}

let core: Promise<HLJSApi> | null = null;
const registered = new Map<string, Promise<boolean>>();

function loadCore(): Promise<HLJSApi> {
  core ??= import("highlight.js/lib/core").then((module) => module.default);
  return core;
}

async function ensureLanguage(hljs: HLJSApi, language: string): Promise<boolean> {
  let pending = registered.get(language);
  if (!pending) {
    const loader = LOADERS[language];
    pending = loader
      ? loader()
          .then((module) => {
            hljs.registerLanguage(language, module.default);
            return true;
          })
          .catch(() => false)
      : Promise.resolve(false);
    registered.set(language, pending);
  }
  return pending;
}

/** Highlighted, sanitized HTML for `code`, or null when the language is not supported. */
export async function highlightCode(code: string, language: string): Promise<string | null> {
  const canonical = canonicalLanguage(language);
  if (!canonical) return null;
  const hljs = await loadCore();
  if (!(await ensureLanguage(hljs, canonical))) return null;
  const result = hljs.highlight(code, { language: canonical, ignoreIllegals: true });
  return sanitizeHighlighted(result.value);
}

/** Highlight every `code[data-language]` inside `root` (skips blocks already done). */
export async function highlightWithin(root: HTMLElement): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>("code[data-language]:not([data-hl])")];
  await Promise.all(
    blocks.map(async (block) => {
      const language = block.dataset.language ?? "";
      const source = block.textContent;
      const html = await highlightCode(source, language).catch(() => null);
      if (html === null || !block.isConnected || block.textContent !== source) return;
      block.innerHTML = html;
      block.dataset.hl = "1";
      block.classList.add("hljs");
    }),
  );
}
