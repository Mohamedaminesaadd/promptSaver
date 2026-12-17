import { CircleAlert, Info } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface FormAlertProps {
  tone?: "error" | "info";
  title: string;
  children?: ReactNode;
}

/** A message at the top of a form: a failure (announced at once) or a notice. */
export function FormAlert({ tone = "error", title, children }: FormAlertProps) {
  const Icon = tone === "error" ? CircleAlert : Info;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex gap-3 rounded-md border p-3 text-body-sm",
        tone === "error"
          ? "border-destructive/25 bg-destructive-subtle text-destructive-subtle-foreground"
          : "border-info/25 bg-info-subtle text-info-subtle-foreground",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="flex flex-col gap-0.5">
        <p className="font-medium">{title}</p>
        {children && <div className="text-foreground">{children}</div>}
      </div>
    </div>
  );
}
