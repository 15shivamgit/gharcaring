import { Skeleton } from "@/components/ui/skeleton";
import { BookingCardSkeleton } from "@/components/booking/booking-card";

/** My bookings while the list loads (P2-T07). */
export default function BookingsLoading() {
  return (
    <div className="space-y-4" data-testid="bookings-loading">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-12 w-full rounded-full" />
      <div className="space-y-3">
        <BookingCardSkeleton />
        <BookingCardSkeleton />
        <BookingCardSkeleton />
      </div>
    </div>
  );
}
