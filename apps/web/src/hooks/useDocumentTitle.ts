import { useEffect } from "react";

const APP_NAME = "PromptOS";

/**
 * Sets `document.title` to "<title> · PromptOS" while the component is mounted. With
 * `enabled` false it leaves the title to someone else (a page that sets its own).
 */
export function useDocumentTitle(title?: string, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const previous = document.title;
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
    return () => {
      document.title = previous;
    };
  }, [title, enabled]);
}
