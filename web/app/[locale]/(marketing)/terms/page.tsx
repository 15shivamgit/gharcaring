import type { Metadata } from "next";
import { getDictionary } from "@/lib/i18n/dictionaries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.terms.title };
}

/** Placeholder until the lawyer-reviewed terms are ready (P0-T11 owner task). */
export default async function TermsPage() {
  const t = await getDictionary();
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 px-4 py-10 md:px-6">
      <h1 className="text-3xl font-bold text-ink">{t.terms.title}</h1>
      <p className="text-ink-muted">{t.terms.placeholder}</p>
    </div>
  );
}
