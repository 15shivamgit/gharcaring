import { Skeleton } from "@/components/ui/skeleton";

/** Booking detail while it loads (P2-T07); the same two columns as the page from lg. */
export default function BookingDetailLoading() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-5 w-32" />
      <div className="flex items-center gap-3">
        <Skeleton className="size-12 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-56" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6">
        <div className="space-y-5">
          <Skeleton className="h-16 w-full rounded-(--radius-lg)" />
          <Skeleton className="h-48 w-full rounded-(--radius-lg)" />
        </div>
        <Skeleton className="h-40 w-full rounded-(--radius-lg)" />
      </div>
    </div>
  );
}
