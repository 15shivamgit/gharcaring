import { cn } from "@/lib/utils/cn";

/** Grey placeholder block shown while data loads. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-[var(--radius-md)] bg-navy-50", className)} />;
}
