import type { Metadata } from "next";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { CONSENT_VERSION } from "@/lib/legal/consent";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.privacy.title };
}

/** Placeholder until the lawyer-reviewed policy is ready (P0-T11 owner task, guides/05 §5). */
export default async function PrivacyPage() {
  const t = await getDictionary();
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 px-4 py-10 md:px-6">
      <h1 className="text-3xl font-bold text-ink">{t.privacy.title}</h1>
      <p className="text-lg text-ink">{t.privacy.summary}</p>
      <p className="text-ink-muted">{t.privacy.placeholder}</p>
      <p className="text-sm text-ink-muted">{fmt(t.privacy.version, { version: CONSENT_VERSION })}</p>
    </div>
  );
}
