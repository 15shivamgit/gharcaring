import Link from "next/link";
import { CalendarCheck, ChevronRight, FileText, Gift, LifeBuoy, MapPin, ShieldCheck } from "lucide-react";
import type { Profile } from "@/lib/db/schema";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { formatPhoneForDisplay } from "@/components/auth/auth-errors";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { DeleteAccountLink } from "@/components/account/delete-account-link";
import { AvatarPicker } from "./avatar-picker";
import { NameForm } from "./name-form";
import { LanguageForm } from "./language-form";

/**
 * Profile basics (P1-T06): photo, name, phone (read-only), language, notifications, message
 * choices (P8-T01), links, sign out, and "Delete my account" (P8-T02).
 * Shared by the customer profile and (later) the partner profile.
 */
export function ProfileSettings({
  profile,
  locale,
  path,
  t,
  addressesLink,
  referLink,
  plansLink,
  notifications,
  messageChoices,
  deleteLink,
}: {
  /** "Delete my account" (P8-T02): below Sign out. */
  deleteLink: { href: string; label: string };
  /** Customer profile only: link to saved addresses. */
  addressesLink?: { href: string; label: string };
  /** Customer profile, while referrals are on (P9-T02): "Refer a friend". */
  referLink?: { href: string; label: string } | null;
  /** Customer profile, while plans are on sale or they have one (P9-T08): "My plans". */
  plansLink?: { href: string; label: string } | null;
  /** The "Notifications" section for this phone (P6-T02), when push is set up. */
  notifications?: React.ReactNode;
  /** "Messages from GharCare" (P8-T01): the optional message choices. */
  messageChoices: React.ReactNode;
  profile: Profile;
  locale: Locale;
  /** This page's own path, e.g. `/en/app/profile` (the language switch reloads it). */
  path: string;
  t: Messages["profile"];
}) {
  const avatarSrc = profile.avatarFileId ? `/api/files/${profile.avatarFileId}` : null;
  const links = [
    ...(plansLink ? [{ ...plansLink, Icon: CalendarCheck }] : []),
    ...(referLink ? [{ ...referLink, Icon: Gift }] : []),
    ...(addressesLink ? [{ ...addressesLink, Icon: MapPin }] : []),
    { href: `/${locale}/contact`, label: t.help, Icon: LifeBuoy },
    { href: `/${locale}/privacy`, label: t.privacy, Icon: ShieldCheck },
    { href: `/${locale}/terms`, label: t.terms, Icon: FileText },
    // Partners also agreed to the partner terms (AC-T11).
    ...(profile.role === "mechanic" ? [{ href: `/${locale}/partner-terms`, label: t.partnerTerms, Icon: FileText }] : []),
  ];

  return (
    <div className="space-y-6">
      <section className="space-y-5 rounded-(--radius-lg) border border-border bg-surface p-4">
        <AvatarPicker src={avatarSrc} name={profile.fullName ?? ""} t={t} />
        <NameForm defaultName={profile.fullName ?? ""} t={t} />
        <div className="space-y-1">
          <p className="text-sm font-semibold text-ink">{t.phoneLabel}</p>
          <p className="text-lg text-ink" dir="ltr" data-testid="profile-phone">
            {formatPhoneForDisplay(profile.phone)}
          </p>
          <p className="text-sm text-ink-muted">{t.phoneHelp}</p>
        </div>
      </section>

      <section aria-labelledby="profile-language" className="space-y-2">
        <h2 id="profile-language" className="text-lg font-bold text-ink">
          {t.languageTitle}
        </h2>
        <LanguageForm current={profile.preferredLocale} path={path} t={t} />
        <p className="text-sm text-ink-muted">{t.languageHelp}</p>
      </section>

      {notifications}

      {messageChoices}

      <section aria-labelledby="profile-more" className="space-y-2">
        <h2 id="profile-more" className="text-lg font-bold text-ink">
          {t.moreTitle}
        </h2>
        <ul className="divide-y divide-border overflow-hidden rounded-(--radius-lg) border border-border bg-surface">
          {links.map(({ href, label, Icon }) => (
            <li key={href}>
              <Link href={href} prefetch={false} className="flex min-h-12 items-center gap-3 px-4 py-3 text-ink hover:bg-navy-50">
                <Icon aria-hidden="true" className="size-5 text-navy-700" />
                <span className="flex-1">{label}</span>
                <ChevronRight aria-hidden="true" className="size-5 text-ink-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <SignOutButton locale={locale} label={t.signOut} block />
      <DeleteAccountLink {...deleteLink} />
    </div>
  );
}
