import type { Metadata } from "next";
import { getDictionary } from "@/lib/i18n/dictionaries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.contact.title };
}

/** Placeholder: the contact form, call/WhatsApp buttons and grievance officer arrive with the website pages (08-screens §1). */
export default async function ContactPage() {
  const t = await getDictionary();
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 px-4 py-10 md:px-6">
      <h1 className="text-3xl font-bold text-ink">{t.contact.title}</h1>
      <p className="text-lg text-ink">{t.contact.body}</p>
      <p className="text-ink-muted">{t.contact.placeholder}</p>
    </div>
  );
}
