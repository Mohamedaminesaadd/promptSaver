import type { ReactNode } from "react";

import { Logo } from "@/components/common/Logo";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface AuthLayoutProps {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** Full-page frame for the screens shown before the app shell: setup and sign-in. */
export function AuthLayout({ title, description, children, footer }: AuthLayoutProps) {
  useDocumentTitle(title);
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <main
        id="main"
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-8 px-5 py-10 sm:py-16"
      >
        <div className="flex flex-col items-center gap-5 text-center">
          <Logo withWordmark />
          <div className="flex flex-col gap-1.5">
            <h1 className="text-h2 text-foreground">{title}</h1>
            {description && (
              <p className="text-body text-balance text-muted-foreground">{description}</p>
            )}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-5 text-card-foreground shadow-raised sm:p-6">
          {children}
        </div>
        {footer && (
          <div className="text-center text-body-sm text-balance text-muted-foreground">
            {footer}
          </div>
        )}
      </main>
    </div>
  );
}
