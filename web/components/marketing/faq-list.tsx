import { ChevronDown } from "lucide-react";
import { Markdown } from "@/components/cms/markdown";

/** Questions as open-on-tap rows (service and city pages, P8-T07); answers are Markdown. No client JS. */
export function FaqList({ title, items }: { title: string; items: { id: string; q: string; a: string }[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="faq-title" data-testid="service-faqs">
      <h2 id="faq-title" className="mb-3 text-lg font-semibold">
        {title}
      </h2>
      <div className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
        {items.map((item) => (
          <details key={item.id} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 font-medium [&::-webkit-details-marker]:hidden">
              {item.q}
              <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-navy-700 transition-transform group-open:rotate-180" />
            </summary>
            <Markdown source={item.a} className="px-4 pb-4 text-ink-muted" />
          </details>
        ))}
      </div>
    </section>
  );
}
