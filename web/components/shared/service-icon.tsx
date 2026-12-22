import { Wrench } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { SERVICE_ICON_KEYS, type ServiceIconKey } from "@/lib/catalog/icons";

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

type IconKey = ServiceIconKey;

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
  plumber: (
    <>
      <rect x="5" y="13" width="22" height="9" rx="3" {...common} fill={TINT} />
      <path d="M27 17.5h3a6 6 0 0 1 6 6V27" {...common} />
      <path d="M16 13V8M11 8h10" {...common} />
      <path d="M36 32c2 3 3 4.5 3 6a3 3 0 0 1-6 0c0-1.5 1-3 3-6Z" {...common} stroke={ORANGE} />
    </>
  ),
  electrician: (
    <>
      <path d="M24 5a12 12 0 0 0-7 21.7V31h14v-4.3A12 12 0 0 0 24 5Z" {...common} fill={TINT} />
      <path d="M18 36h12M20 41h8" {...common} />
      <path d="M26 11l-5 8h6l-4 7" {...common} stroke={ORANGE} />
    </>
  ),
  carpenter: (
    <>
      <path d="M7 9h22l5 4.5-5 4.5H7Z" {...common} fill={TINT} />
      <rect x="16" y="18" width="7" height="24" rx="2.5" {...common} stroke={ORANGE} />
    </>
  ),
  waste: (
    <>
      <path d="M12 14h24l-2.5 28h-19Z" {...common} fill={TINT} />
      <path d="M8 14h32M19 14V9h10v5" {...common} />
      <path d="M20 21v15M28 21v15" {...common} stroke={ORANGE} />
    </>
  ),
  scrap: (
    <>
      <path d="M6 30h36l-4 10H10Z" {...common} fill={TINT} />
      <path d="M14 30V17l8 5V12l12 7v11" {...common} />
      <circle cx="16" cy="40" r="1" {...common} stroke={ORANGE} />
      <path d="M33 8l3 3-3 3M36 11h-7" {...common} stroke={ORANGE} />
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
