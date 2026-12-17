import { Logo } from "@/components/common/Logo";

/** Brief full-page placeholder while the app learns whether the browser is signed in. */
export function FullPageStatus({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background"
    >
      <Logo className="animate-pulse motion-reduce:animate-none" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
