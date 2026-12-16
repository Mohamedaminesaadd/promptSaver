import { cn } from "@/lib/utils";

interface LogoProps {
  /** Show the "PromptOS" wordmark next to the mark. */
  withWordmark?: boolean;
  className?: string;
}

/** The PromptOS mark (an original "P" glyph on a primary tile), drawn from theme tokens. */
export function Logo({ withWordmark = false, className }: LogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg
        viewBox="0 0 32 32"
        className="size-7 shrink-0"
        aria-hidden="true"
        focusable="false"
        data-slot="logo-mark"
      >
        <rect width="32" height="32" rx="8" className="fill-primary" />
        <path
          d="M11 22.5V10h6.25a4.5 4.5 0 0 1 0 9H14"
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-primary-foreground"
        />
      </svg>
      {withWordmark && <span className="text-h4 tracking-tight text-foreground">PromptOS</span>}
    </span>
  );
}
