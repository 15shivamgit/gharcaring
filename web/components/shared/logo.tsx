import { cn } from "@/lib/utils/cn";

/** House + check mark brand mark (from the original prototype). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn("size-10", className)}>
      <rect width="44" height="44" x="0" y="0" rx="13" fill="#123B69" />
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

export function Logo({ tagline, className }: { tagline?: string; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5 text-navy-700", className)}>
      <LogoMark />
      <span className="flex flex-col leading-tight">
        <strong className="text-xl font-bold tracking-tight">GharCare</strong>
        {tagline ? <small className="text-[11px] text-ink-muted">{tagline}</small> : null}
      </span>
    </span>
  );
}
