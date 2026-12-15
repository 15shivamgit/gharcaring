import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { DeleteAccountScreen } from "@/components/account/delete-account-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.account.deleteTitle };
}

/**
 * Partner: Delete my account (P8-T02). In the setup group (no bottom nav), so it opens in every
 * application state — draft, pending, rejected, suspended or approved. "Back" opens the profile,
 * which sends a partner who isn't approved yet to their own screen.
 */
export default async function PartnerDeleteAccountPage() {
  const locale = await getLocale();
  const session = await requireRole("mechanic", locale);
  return <DeleteAccountScreen session={session} locale={locale} backHref={`/${locale}/partner/profile`} />;
}
