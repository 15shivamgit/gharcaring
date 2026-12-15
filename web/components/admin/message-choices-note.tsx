import { fmt } from "@/lib/i18n/format";
import { formatDateIST } from "@/lib/utils/dates";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import type { MessageChoiceTimes } from "@/lib/data/message-choices";

/** Staff see a customer's or partner's message choices (P8-T01, guides/05 §5.2); partners have no offers line. */
export function MessageChoicesNote({ times, partner, locale, t }: { times: MessageChoiceTimes; partner: boolean; locale: Locale; t: Messages["admin"]["privacy"] }) {
  const line = (since: Date | null, on: string, off: string) => (since ? fmt(on, { date: formatDateIST(since, locale) }) : off);
  return (
    <div className="space-y-1 text-sm text-ink" data-testid="message-choices-note">
      <p className="font-semibold">{t.choicesTitle}</p>
      <ul className="space-y-0.5 text-ink-muted">
        {partner ? null : <li>{line(times.marketingSince, t.marketingOn, t.marketingOff)}</li>}
        <li>{line(times.whatsappSince, t.whatsappOn, t.whatsappOff)}</li>
      </ul>
    </div>
  );
}
