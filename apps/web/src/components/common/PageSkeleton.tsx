import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder while a route's code loads. Mirrors the PageHeader and first section. */
export function PageSkeleton() {
  return (
    <div className="flex flex-col gap-(--space-section)" role="status" aria-label="Loading page">
      <div className="flex items-start gap-4">
        <Skeleton className="hidden size-11 rounded-md sm:block" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-5 w-full max-w-md" />
        </div>
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
