import { Star } from "lucide-react";
import { cn } from "@/lib/utils/cn";

/** Read-only stars (P6-T07): `rating` of 5 filled, one label for screen readers. */
export function Stars({ rating, label, className }: { rating: number; label: string; className?: string }) {
  return (
    <span role="img" aria-label={label} className={cn("inline-flex items-center gap-0.5", className)} data-testid="stars" data-rating={rating}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} aria-hidden="true" className={cn("size-4", n <= rating ? "fill-orange-500 text-orange-500" : "text-ink-subtle")} />
      ))}
    </span>
  );
}
