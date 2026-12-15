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
}: {
  partner: boolean;
  initial: MessageChoices;
  t: Messages["choices"];
  /** "Optional. You can change these any time in Profile." (not on the profile itself). */
  showOptional?: boolean;
  /** A section heading's size (the profile). */
  large?: boolean;
}) {
  const boxes = [
    ...(partner ? [] : [{ name: "marketing" as const, label: t.marketing }]),
    { name: "whatsapp" as const, label: partner ? t.whatsappPartner : t.whatsappCustomer },
  ];
  return (
    <fieldset className="min-w-0 space-y-2" data-testid="message-choices">
      <legend className={large ? "mb-2 text-lg font-bold text-ink" : "mb-2 font-semibold text-ink"}>{t.title}</legend>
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
