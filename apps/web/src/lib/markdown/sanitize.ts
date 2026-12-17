import DOMPurify from "dompurify";

import { resolveApiBaseUrl } from "@/services/api";

/**
 * Sanitizer for rendered Markdown (ARCHITECTURE.md §5.4). The renderer already escapes raw
 * HTML; this is the second wall:
 *
 * - HTML profile only (no SVG or MathML), no scripts, styles, frames, objects or forms;
 * - event-handler attributes and `javascript:` (or any non-allowlisted) URLs are removed;
 * - links to other sites open in a new tab with `rel="noopener noreferrer nofollow"`;
 * - images from other sites are replaced by a placeholder unless the user allowed
 *   external images in Settings (they would reveal the reader's address to that site).
 */

export interface SanitizeOptions {
  allowExternalImages?: boolean;
}

const FORBID_TAGS = [
  "style",
  "script",
  "iframe",
  "frame",
  "object",
  "embed",
  "form",
  "button",
  "textarea",
  "select",
  "option",
  "link",
  "meta",
  "base",
  "video",
  "audio",
  "source",
  "picture",
];
const FORBID_ATTR = ["style", "srcset", "formaction", "action", "background", "ping"];
const ALLOWED_URI = /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

let current: Required<SanitizeOptions> = { allowExternalImages: false };
let hooksInstalled = false;

function internalOrigins(): Set<string> {
  const origins = new Set([globalThis.location.origin]);
  try {
    origins.add(new URL(resolveApiBaseUrl()).origin);
  } catch {
    // A malformed VITE_API_BASE_URL leaves only the page origin as internal.
  }
  return origins;
}

/** True for an absolute http(s) URL on another origin. */
export function isExternalUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value) && !value.startsWith("//")) return false;
  try {
    const url = new URL(value, globalThis.location.href);
    return !internalOrigins().has(url.origin);
  } catch {
    return true;
  }
}

function installHooks(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node instanceof HTMLAnchorElement) {
      const href = node.getAttribute("href") ?? "";
      if (isExternalUrl(href)) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer nofollow");
        node.classList.add("md-external");
      } else {
        node.removeAttribute("target");
      }
    }
    if (node instanceof HTMLImageElement) {
      const src = node.getAttribute("src") ?? "";
      if (isExternalUrl(src) && !current.allowExternalImages) {
        node.removeAttribute("src");
        node.setAttribute("data-blocked-src", src);
      }
      node.setAttribute("referrerpolicy", "no-referrer");
      if (!node.hasAttribute("loading")) node.setAttribute("loading", "lazy");
    }
    if (node instanceof HTMLInputElement && node.type !== "checkbox") {
      node.remove();
    }
  });
}

/** Replace blocked images with a visible, labelled placeholder. */
function placeholderForBlockedImages(fragment: DocumentFragment): void {
  for (const image of fragment.querySelectorAll("img[data-blocked-src]")) {
    const placeholder = document.createElement("span");
    placeholder.className = "md-blocked-image";
    const source = image.getAttribute("data-blocked-src") ?? "";
    let host = source;
    try {
      host = new URL(source, globalThis.location.href).host;
    } catch {
      // Keep the raw value.
    }
    placeholder.setAttribute("data-blocked-src", source);
    placeholder.textContent = `External image blocked (${host})${
      image.getAttribute("alt") ? `: ${image.getAttribute("alt") ?? ""}` : ""
    }`;
    placeholder.title = "Allow external images in Settings → Editor to show it.";
    image.replaceWith(placeholder);
  }
}

/** Sanitized DOM for rendered Markdown HTML. */
export function sanitizeToFragment(html: string, options: SanitizeOptions = {}): DocumentFragment {
  installHooks();
  current = { allowExternalImages: options.allowExternalImages ?? false };
  try {
    const fragment = DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      FORBID_TAGS,
      FORBID_ATTR,
      ALLOWED_URI_REGEXP: ALLOWED_URI,
      ALLOW_DATA_ATTR: true,
      RETURN_DOM_FRAGMENT: true,
    });
    const result = fragment ?? document.createDocumentFragment();
    placeholderForBlockedImages(result);
    // Code blocks scroll sideways on narrow panes: keyboard users must reach them too.
    for (const block of result.querySelectorAll("pre")) block.setAttribute("tabindex", "0");
    return result;
  } finally {
    current = { allowExternalImages: false };
  }
}

/** Sanitized HTML string (tests and places that need a string). */
export function sanitizeHtml(html: string, options: SanitizeOptions = {}): string {
  const container = document.createElement("div");
  container.append(sanitizeToFragment(html, options));
  return container.innerHTML;
}

/** Sanitize the output of highlight.js (spans with classes only). */
export function sanitizeHighlighted(html: string): string {
  return DOMPurify.sanitize(html, { ALLOWED_TAGS: ["span"], ALLOWED_ATTR: ["class"] });
}
