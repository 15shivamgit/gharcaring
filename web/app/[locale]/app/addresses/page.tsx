import type { Metadata } from "next";
import { MapPin, Plus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { listOwnAddresses } from "@/lib/data/addresses";
import { EmptyState } from "@/components/shared/empty-state";
import { ButtonLink } from "@/components/shared/button-link";
import { AddressCard } from "@/components/address/address-card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.addresses.title };
}

/** Saved addresses (P1-T08, FR-C-02). */
export default async function AddressesPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  const list = await listOwnAddresses(session.actor);
  const newHref = `/${locale}/app/addresses/new`;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t.addresses.title}</h1>
        {list.length > 0 ? (
          <ButtonLink href={newHref} variant="light" size="sm" prefetch={false}>
            <Plus aria-hidden="true" />
            {t.addresses.add}
          </ButtonLink>
        ) : null}
      </div>
      {list.length === 0 ? (
        <EmptyState
          icon={MapPin}
          title={t.addresses.emptyTitle}
          body={t.addresses.emptyBody}
          action={
            <ButtonLink href={newHref} variant="cta" prefetch={false}>
              <Plus aria-hidden="true" />
              {t.addresses.add}
            </ButtonLink>
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((address) => (
            <li key={address.id}>
              <AddressCard address={address} locale={locale} t={t.addresses} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
