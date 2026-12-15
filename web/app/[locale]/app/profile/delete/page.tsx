import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { DeleteAccountScreen } from "@/components/account/delete-account-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.account.deleteTitle };
}

/** Customer: Delete my account (P8-T02, guides/05 §5.1). Inside the layout's RoleGate + Suspense. */
export default async function DeleteAccountPage() {
  const locale = await getLocale();
  const session = await requireRole("customer", locale);
  return <DeleteAccountScreen session={session} locale={locale} backHref={`/${locale}/app/profile`} />;
}
