import { Skeleton } from "@/components/ui/skeleton";
import { BookingCardSkeleton } from "@/components/booking/booking-card";

/** My bookings while the list loads (P2-T07). */
export default function BookingsLoading() {
  return (
    <div className="space-y-4" data-testid="bookings-loading">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-12 w-full rounded-full sm:max-w-sm" />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <BookingCardSkeleton />
        <BookingCardSkeleton />
        <BookingCardSkeleton />
      </div>
    </div>
  );
}
