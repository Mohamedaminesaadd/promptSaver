import { Command, FileQuestion, House } from "lucide-react";
import { Link } from "react-router";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useOverlayStore } from "@/stores/overlay-store";

export function NotFoundPage() {
  const openOverlay = useOverlayStore((state) => state.open);

  return (
    <section className="flex flex-col items-center px-4 py-16 text-center sm:py-24">
      <div
        className="mb-5 flex size-12 items-center justify-center rounded-full bg-surface-muted text-muted-foreground"
        aria-hidden="true"
      >
        <FileQuestion className="size-6" />
      </div>
      <Badge variant="outline" className="mb-3">
        404
      </Badge>
      <h1 className="text-h1 text-balance text-foreground">Page not found</h1>
      <p className="mt-2 max-w-md text-body-lg text-pretty text-muted-foreground">
        This address does not match any page in PromptOS. It may have moved, or the link may be
        mistyped.
      </p>
      <div className="mt-6 flex flex-col items-center gap-2 sm:flex-row">
        <Button asChild>
          <Link to="/">
            <House aria-hidden="true" />
            Back to home
          </Link>
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            openOverlay("command-palette");
          }}
        >
          <Command aria-hidden="true" />
          Open command palette
        </Button>
      </div>
    </section>
  );
}
