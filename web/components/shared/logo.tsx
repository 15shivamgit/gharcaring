import { cn } from "@/lib/utils/cn";
import { WRENCH_PATH } from "@/lib/brand/logo-svg";

/** House + check mark brand mark (from the original prototype). The tile follows the colour preset (AC-T20). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn("size-10", className)}>
      <rect width="44" height="44" x="0" y="0" rx="13" className="fill-navy-700" />
      <path
        d="M10 23.5 22 13l12 10.5"
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M14 21v11a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 30 32V21" fill="none" stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="38" cy="38" r="9" fill="#15966A" stroke="#fff" strokeWidth="2.5" />
      <path d="m34 38.2 2.6 2.6 5-5.3" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** "GharCare Partner" mark (P3-T12): navy-900 tile, the same house, an orange wrench badge. */
export function PartnerLogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn("size-10", className)}>
      <rect width="44" height="44" x="0" y="0" rx="13" fill="#0B2B50" />
      <path
        d="M10 23.5 22 13l12 10.5"
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M14 21v11a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 30 32V21" fill="none" stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="38" cy="38" r="9.5" fill="#F28C20" stroke="#fff" strokeWidth="2.5" />
      <g transform="translate(32 32) scale(0.5)">
        <path d={WRENCH_PATH} fill="none" stroke="#0B2B50" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/**
 * Mark, name and tagline. `markSrc`: the theme's logo picture (Website → Theme, AC-T20) in place of
 * the house mark, in the same 40 × 40 box so nothing moves.
 */
export function Logo({ tagline, markSrc, className }: { tagline?: string; markSrc?: string | null; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5 text-navy-700", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 40 px box; next/image adds nothing here */}
      {markSrc ? <img src={markSrc} alt="" width={40} height={40} className="size-10 shrink-0 object-contain" data-testid="logo-image" /> : <LogoMark />}
      <span className="flex flex-col leading-tight">
        <strong className="text-xl font-bold tracking-tight">GharCare</strong>
        {tagline ? <small className="text-[11px] text-ink-muted">{tagline}</small> : null}
      </span>
    </span>
  );
}
