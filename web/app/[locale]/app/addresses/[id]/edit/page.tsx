import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { getAddress } from "@/lib/data/addresses";
import { isAppError } from "@/lib/errors";
import { AddressForm } from "@/components/address/address-form";
import { BackLink } from "@/components/address/back-link";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.addresses.editTitle };
}

export default async function EditAddressPage({ params }: PageProps<"/[locale]/app/addresses/[id]/edit">) {
  const [t, locale, { id }] = await Promise.all([getDictionary(), getLocale(), params]);
  const session = await requireRole("customer", locale);

  let address;
  try {
    address = await getAddress(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  // Staff can read any address, but this screen edits your own.
  if (address.userId !== session.userId) notFound();

  return (
    <div className="space-y-4">
      <BackLink href={`/${locale}/app/addresses`} label={t.addresses.back} />
      <h1 className="text-2xl font-bold">{t.addresses.editTitle}</h1>
      <AddressForm initial={address} locale={locale} t={t.addresses} tm={t.map} />
    </div>
  );
}
