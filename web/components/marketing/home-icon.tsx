import {
  BadgeCheck,
  CalendarCheck,
  ClipboardCheck,
  Clock,
  IndianRupee,
  MapPinned,
  Phone,
  ShieldCheck,
  Star,
  ThumbsUp,
  UserCheck,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { HomeIcon as IconName } from "@/lib/cms/home";

/** The fixed icon set home page sections may use (AC-T10, lib/cms/home.ts HOME_ICONS). */
export const HOME_ICON_COMPONENTS: Record<IconName, LucideIcon> = {
  "calendar-check": CalendarCheck,
  "user-check": UserCheck,
  "clipboard-check": ClipboardCheck,
  star: Star,
  "badge-check": BadgeCheck,
  "indian-rupee": IndianRupee,
  "shield-check": ShieldCheck,
  "map-pinned": MapPinned,
  wrench: Wrench,
  clock: Clock,
  "thumbs-up": ThumbsUp,
  phone: Phone,
};

export function HomeIcon({ name, className }: { name: string; className?: string }) {
  const Icon = HOME_ICON_COMPONENTS[name as IconName] ?? Star;
  return <Icon aria-hidden="true" className={className} />;
}
