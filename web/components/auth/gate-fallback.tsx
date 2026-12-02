import { Skeleton } from "@/components/ui/card";

/** Shown for a moment while the role gate checks the session. */
export function GateFallback() {
  return (
    <div className="space-y-4" aria-busy="true">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  );
}
