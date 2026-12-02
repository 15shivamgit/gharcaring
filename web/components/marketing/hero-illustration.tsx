/** Lightweight inline hero art (no image request, < 2 KB). */
export function HeroIllustration() {
  return (
    <svg viewBox="0 0 260 220" aria-hidden="true" className="h-auto w-full max-w-[260px]">
      <circle cx="130" cy="120" r="96" fill="#1a4a7c" />
      <path d="M58 118 130 58l72 60" fill="none" stroke="#ffffff" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M78 108v62a8 8 0 0 0 8 8h88a8 8 0 0 0 8-8v-62" fill="#214e7e" stroke="#ffffff" strokeWidth="10" strokeLinejoin="round" />
      <rect x="114" y="132" width="32" height="46" rx="4" fill="#F28C20" />
      <g transform="rotate(-35 196 160)">
        <rect x="186" y="118" width="18" height="74" rx="9" fill="#dce6f2" />
        <path d="M181 118a14 14 0 0 1 28 0v6h-8v-8h-12v8h-8Z" fill="#dce6f2" />
      </g>
      <circle cx="206" cy="58" r="26" fill="#15966A" stroke="#ffffff" strokeWidth="6" />
      <path d="m194 58 8 8 15-16" fill="none" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
