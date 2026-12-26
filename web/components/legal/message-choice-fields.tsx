import type { Messages } from "@/lib/i18n/messages";
import type { MessageChoices } from "@/lib/privacy/message-choices";

/**
 * The optional message choices (P8-T01, guides/05 §5.2) as two unticked-by-default checkboxes
 * named `marketing` and `whatsapp`, inside a fieldset. Customers get both; partners only WhatsApp
 * updates. Used by sign-up, the re-consent sheet and the profile.
 */
export function MessageChoiceFields({
  partner,
  initial,
  t,
  showOptional = true,
  large = false,
  children,
}: {
  partner: boolean;
  initial: MessageChoices;
  t: Messages["choices"];
  /** "Optional. You can change these any time in Profile." (not on the profile itself). */
  showOptional?: boolean;
  /** The profile: a section heading, and the boxes, note and `children` (Save) in one card. */
  large?: boolean;
  children?: React.ReactNode;
}) {
  const boxes = [
    ...(partner ? [] : [{ name: "marketing" as const, label: t.marketing }]),
    { name: "whatsapp" as const, label: partner ? t.whatsappPartner : t.whatsappCustomer },
  ];
  if (large) {
    return (
      <fieldset className="min-w-0" data-testid="message-choices">
        <legend className="mb-2 text-lg font-bold text-ink">{t.title}</legend>
        <div className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
          <div className="divide-y divide-border">
            {boxes.map((box) => (
              <label key={box.name} className="flex min-h-12 cursor-pointer items-start gap-3 py-3 first:pt-0 last:pb-0 only:min-h-0">
                <input name={box.name} type="checkbox" defaultChecked={initial[box.name]} className="mt-0.5 size-5 shrink-0 accent-navy-700" />
                <span className="text-ink">{box.label}</span>
              </label>
            ))}
          </div>
          <p className="text-sm text-ink-muted">{partner ? t.notePartner : t.noteCustomer}</p>
          {children}
        </div>
      </fieldset>
    );
  }
  return (
    <fieldset className="min-w-0 space-y-2" data-testid="message-choices">
      <legend className="mb-2 font-semibold text-ink">{t.title}</legend>
      {showOptional ? <p className="text-sm text-ink-muted">{t.optional}</p> : null}
      {boxes.map((box) => (
        <label key={box.name} className="flex cursor-pointer items-start gap-3 rounded-[10px] border-2 border-border bg-surface p-3">
          <input name={box.name} type="checkbox" defaultChecked={initial[box.name]} className="mt-0.5 size-5 shrink-0 accent-navy-700" />
          <span className="text-sm text-ink">{box.label}</span>
        </label>
      ))}
      <p className="text-sm text-ink-muted">{partner ? t.notePartner : t.noteCustomer}</p>
    </fieldset>
  );
}
