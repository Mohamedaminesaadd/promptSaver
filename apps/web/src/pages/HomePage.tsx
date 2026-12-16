import { Activity, ArrowRight } from "lucide-react";
import { Link } from "react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

export function HomePage() {
  useDocumentTitle();

  return (
    <div className="space-y-8">
      <PageHeader
        title="PromptOS"
        description="Your self-hosted knowledge and AI workspace. This is the foundation build: the vault, editor, assistant and other modules arrive in later phases."
      />
      <Link
        to="/system"
        className="block rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <Card className="transition-colors hover:bg-secondary/40">
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Activity className="size-5 text-muted-foreground" aria-hidden="true" />
              <div>
                <CardTitle>System status</CardTitle>
                <CardDescription>Check the API, database, migrations and vault.</CardDescription>
              </div>
            </div>
            <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
          </CardHeader>
        </Card>
      </Link>
    </div>
  );
}
