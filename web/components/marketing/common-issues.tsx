import { Check } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import { localized, type PublicService } from "@/lib/catalog/model";

/** "Common problems we fix" chips (service and city pages); nothing when the service lists none. */
export function CommonIssues({ service, locale, title }: { service: PublicService; locale: Locale; title: string }) {
  if (service.commonIssues.length === 0) return null;
  return (
    <section aria-labelledby="issues-title">
      <h2 id="issues-title" className="mb-3 text-lg font-semibold">
        {title}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {service.commonIssues.map((issue) => (
          <li key={issue.en} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-sm">
            <Check aria-hidden="true" className="size-4 text-green-700" />
            {localized(issue, locale)}
          </li>
        ))}
      </ul>
    </section>
  );
}
