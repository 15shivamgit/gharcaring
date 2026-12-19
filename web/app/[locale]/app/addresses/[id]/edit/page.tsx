import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { safeNextPath } from "@/lib/auth/next-url";
import { getAddress } from "@/lib/data/addresses";
import { isAppError } from "@/lib/errors";
import { AddressForm } from "@/components/address/address-form";
import { BackLink } from "@/components/address/back-link";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.addresses.editTitle };
}

/** Edit an address. `?next=` returns to the caller after saving (P4-T04: booking step 2's "Set exact location"). */
export default async function EditAddressPage({ params, searchParams }: PageProps<"/[locale]/app/addresses/[id]/edit">) {
  const [t, locale, { id }] = await Promise.all([getDictionary(), getLocale(), params]);
  const session = await requireRole("customer", locale);
  const next = safeNextPath((await searchParams).next);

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
      <BackLink href={next ?? `/${locale}/app/addresses`} label={t.addresses.back} />
      <h1 className="text-2xl font-bold">{t.addresses.editTitle}</h1>
      <AddressForm initial={address} locale={locale} next={next} t={t.addresses} tm={t.map} />
    </div>
  );
}
