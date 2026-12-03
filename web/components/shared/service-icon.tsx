import { Wrench } from "lucide-react";
import { cn } from "@/lib/utils/cn";

/**
 * Duotone service icons (navy line + orange accent). Emoji are avoided on
 * purpose: they render differently on every Android version (guides/03 §7).
 */
const NAVY = "#123B69";
const ORANGE = "#F28C20";
const TINT = "#EEF3F9";

const common = {
  fill: "none",
  stroke: NAVY,
  strokeWidth: 2.2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

/** Built-in duotone icons, keyed by `service_categories.icon`. */
export const SERVICE_ICON_KEYS = ["ac", "fridge", "ro", "geyser", "induction", "washingMachine"] as const;
type IconKey = (typeof SERVICE_ICON_KEYS)[number];

const ICONS: Record<IconKey, React.ReactNode> = {
  ac: (
    <>
      <rect x="6" y="10" width="36" height="14" rx="4" {...common} fill={TINT} />
      <path d="M11 19h26" {...common} />
      <path d="M16 30c0 3-2 3-2 6M24 30c0 3-2 3-2 6M32 30c0 3-2 3-2 6" {...common} stroke={ORANGE} />
    </>
  ),
  fridge: (
    <>
      <rect x="13" y="5" width="22" height="38" rx="4" {...common} fill={TINT} />
      <path d="M13 19h22" {...common} />
      <path d="M18 11v4M18 24v6" {...common} stroke={ORANGE} />
    </>
  ),
  ro: (
    <>
      <path d="M24 6c6 8 10 13 10 19a10 10 0 0 1-20 0c0-6 4-11 10-19Z" {...common} fill={TINT} />
      <path d="M19 27a5 5 0 0 0 5 5" {...common} stroke={ORANGE} />
      <path d="M14 42h20" {...common} />
    </>
  ),
  geyser: (
    <>
      <rect x="12" y="6" width="24" height="30" rx="10" {...common} fill={TINT} />
      <circle cx="24" cy="17" r="3" {...common} stroke={ORANGE} />
      <path d="M18 36v4M30 36v4M22 25h4" {...common} />
      <path d="M21 42c1-1.5-1-2.5 0-4M27 42c1-1.5-1-2.5 0-4" {...common} stroke={ORANGE} />
    </>
  ),
  induction: (
    <>
      <rect x="6" y="12" width="36" height="24" rx="5" {...common} fill={TINT} />
      <circle cx="20" cy="24" r="6" {...common} stroke={ORANGE} />
      <circle cx="20" cy="24" r="2" {...common} stroke={ORANGE} />
      <path d="M33 20h3M33 24h3M33 28h3" {...common} />
    </>
  ),
  washingMachine: (
    <>
      <rect x="9" y="5" width="30" height="38" rx="4" {...common} fill={TINT} />
      <path d="M9 13h30M14 9h4" {...common} />
      <circle cx="24" cy="28" r="9" {...common} />
      <path d="M18.5 29c2 2 4 2 5.5 0s3.5-2 5.5 0" {...common} stroke={ORANGE} />
    </>
  ),
};

function isIconKey(icon: string): icon is IconKey {
  return (SERVICE_ICON_KEYS as readonly string[]).includes(icon);
}

/** A category's icon; unknown keys (a service added later by an admin) get a generic wrench. */
export function ServiceIcon({ icon, className }: { icon: string; className?: string }) {
  if (!isIconKey(icon)) {
    return (
      <span aria-hidden="true" className={cn("grid size-12 place-items-center text-navy-700", className)}>
        <Wrench className="size-3/5" />
      </span>
    );
  }
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn("size-12", className)}>
      {ICONS[icon]}
    </svg>
  );
}
