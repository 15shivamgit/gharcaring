import { KeyRound } from "lucide-react";

/**
 * The start code on the customer's booking detail (P3-T11, FR-C-13, 06 §5): shown from `assigned`
 * until the job starts, for the customer to read out to the technician at the door. One big box
 * per digit so it reads easily from arm's length.
 */
export function OtpDisplay({ code, title, help, id = "otp-title" }: { code: string; title: string; help: string; id?: string }) {
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-[var(--radius-lg)] border-2 border-navy-700 bg-surface p-4 text-center">
      <h2 id={id} className="flex items-center justify-center gap-2 font-semibold">
        <KeyRound aria-hidden="true" className="size-4 text-navy-700" />
        {title}
      </h2>
      <p className="flex justify-center gap-2" data-testid="start-otp">
        {[...code].map((digit, i) => (
          <span
            key={i}
            className="grid h-16 w-13 place-items-center rounded-[var(--radius-md)] bg-navy-50 text-4xl font-bold text-navy-900 tabular-nums"
          >
            {digit}
          </span>
        ))}
      </p>
      <p className="text-sm text-ink-muted">{help}</p>
    </section>
  );
}
