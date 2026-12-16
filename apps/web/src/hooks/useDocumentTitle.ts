import { useEffect } from "react";

const APP_NAME = "PromptOS";

/** Sets `document.title` to "<title> · PromptOS" while the component is mounted. */
export function useDocumentTitle(title?: string): void {
  useEffect(() => {
    const previous = document.title;
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
