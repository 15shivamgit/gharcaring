import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { safeNextPath } from "@/lib/auth/next-url";
import { AddressForm } from "@/components/address/address-form";
import { BackLink } from "@/components/address/back-link";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.addresses.newTitle };
}

/** New address. `?next=` returns to the caller (e.g. the booking flow) after saving. */
export default async function NewAddressPage({ searchParams }: PageProps<"/[locale]/app/addresses/new">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  await requireRole("customer", locale);
  const next = safeNextPath((await searchParams).next);
  return (
    <div className="space-y-4">
      <BackLink href={next ?? `/${locale}/app/addresses`} label={t.addresses.back} />
      <h1 className="text-2xl font-bold">{t.addresses.newTitle}</h1>
      <AddressForm locale={locale} next={next} t={t.addresses} tm={t.map} />
    </div>
  );
}
