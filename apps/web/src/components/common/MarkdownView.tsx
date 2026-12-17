import { useDeferredValue, useLayoutEffect, useMemo, useRef, type MouseEvent } from "react";
import { useNavigate } from "react-router";

import { highlightWithin } from "@/lib/markdown/highlight";
import { renderMarkdown, type RenderEnv } from "@/lib/markdown/renderer";
import { sanitizeToFragment } from "@/lib/markdown/sanitize";
import { cn } from "@/lib/utils";

export interface MarkdownViewProps {
  /** Markdown body (without frontmatter). */
  source: string;
  /** URL for an embed target (`![[image.png]]`), or null when it does not resolve. */
  resolveAttachment?: RenderEnv["resolveAttachment"];
  /** Id of the note being shown: wikilinks resolve relative to its folder. */
  sourceId?: string;
  /** Load images from other sites (off unless the user allowed it in Settings). */
  allowExternalImages?: boolean;
  className?: string;
  "aria-label"?: string;
}

/**
 * Rendered Markdown (ARCHITECTURE.md §5.4): markdown-it with the backend's syntax rules,
 * sanitized by DOMPurify and inserted as DOM nodes (never as an HTML string through React).
 * Code blocks are highlighted once their language chunk has loaded.
 *
 * Clicks are delegated: wikilinks and other app links navigate inside the SPA, `#anchors`
 * scroll within the view, and links to other sites open in a new tab (`rel="noopener"`).
 */
export function MarkdownView({
  source,
  resolveAttachment,
  sourceId,
  allowExternalImages = false,
  className,
  "aria-label": ariaLabel,
}: MarkdownViewProps) {
  const deferred = useDeferredValue(source);
  const containerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const html = useMemo(
    () => renderMarkdown(deferred, { resolveAttachment, sourceId }),
    [deferred, resolveAttachment, sourceId],
  );

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.replaceChildren(sanitizeToFragment(html, { allowExternalImages }));
    void highlightWithin(container);
  }, [html, allowExternalImages]);

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const anchor = target.closest("a");
    if (!anchor || !containerRef.current?.contains(anchor)) return;
    const href = anchor.getAttribute("href") ?? "";
    if (anchor.target === "_blank") return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    if (href.startsWith("#")) {
      event.preventDefault();
      const id = decodeURIComponent(href.slice(1));
      const heading = containerRef.current.querySelector(`[id="${CSS.escape(id)}"]`);
      heading?.scrollIntoView({ block: "start" });
      return;
    }
    if (href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/api/")) {
      event.preventDefault();
      void navigate(href);
    }
  };

  return (
    // The container only delegates link clicks; the links inside stay keyboard-operable
    // (Enter on a focused link dispatches a click that bubbles here).
    <div
      ref={containerRef}
      className={cn("md-prose", className)}
      onClick={onClick}
      aria-label={ariaLabel}
      data-testid="markdown-view"
    />
  );
}
