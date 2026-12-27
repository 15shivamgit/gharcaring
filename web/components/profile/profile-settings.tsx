import Link from "next/link";
import { ChevronRight, FileText, LifeBuoy, Lock, Mail, ShieldCheck } from "lucide-react";
import type { Profile } from "@/lib/db/schema";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { formatMonthIST } from "@/lib/utils/dates";
import { formatPhoneForDisplay } from "@/components/auth/auth-errors";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { DeleteAccountLink } from "@/components/account/delete-account-link";
import { AvatarPicker } from "./avatar-picker";
import { NameForm } from "./name-form";
import { LanguageForm } from "./language-form";

/** One row of a profile list: an icon tile, the label, an optional line under it, and a chevron. */
export type ProfileRow = { href: string; label: string; hint?: string; icon: React.ReactNode; testId?: string };

/** The rounded list the rows sit in (the help row of the customer profile uses it too). */
const LIST = "divide-y divide-border overflow-hidden rounded-(--radius-lg) border border-border bg-surface";

/**
 * Profile (P1-T06, 08 §1.3): a header card (photo with a camera badge, name, phone, "Member since",
 * and **Edit name** behind a disclosure), then **Your account** (the role's own rows), Language,
 * Notifications (P6-T02), Messages from GharCare (P8-T01), **Help & legal**, Sign out and
 * "Delete my account" (P8-T02); **Blocked in chat** when there is someone (P9-T14). Shared by the
 * customer profile and the partner profile.
 */
export function ProfileSettings({
  profile,
  locale,
  path,
  t,
  accountLinks = [],
  blockedPeople,
  help,
  notifications,
  notificationsSide = "right",
  messageChoices,
  deleteLink,
}: {
  /** "Delete my account" (P8-T02): below Sign out. */
  deleteLink: { href: string; label: string };
  /** "Your account": customers' addresses, plans, referrals; partners' reviews and working hours. */
  accountLinks?: ProfileRow[];
  /**
   * "Blocked in chat" (P9-T14, `BlockedSection`): shows nothing while there is nobody. On the side
   * without Notifications: under Your account (the partner) or under Messages from GharCare (the customer).
   */
  blockedPeople: React.ReactNode;
  /** The first "Help & legal" row (the customer's help sheet, then "Contact us"); without it, "Help & support" links to the contact page. */
  help?: React.ReactNode;
  /** The "Notifications" section for this phone (P6-T02), when push is set up. */
  notifications?: React.ReactNode;
  /**
   * The lg column Notifications sits in, to keep the two columns about the same height: "left" under
   * Language (the customer, with up to three account rows), "right" above Messages from GharCare (the
   * partner, two rows). Phones show one column in the same DOM order either way.
   */
  notificationsSide?: "left" | "right";
  /** "Messages from GharCare" (P8-T01): the optional message choices. */
  messageChoices: React.ReactNode;
  profile: Profile;
  locale: Locale;
  /** This page's own path, e.g. `/en/app/profile` (the language switch reloads it). */
  path: string;
  t: Messages["profile"];
}) {
  const avatarSrc = profile.avatarFileId ? `/api/files/${profile.avatarFileId}` : null;
  const phone = formatPhoneForDisplay(profile.phone);
  const name = profile.fullName?.trim() ?? "";
  const legal: ProfileRow[] = [
    // With the help sheet as the first row, the contact page (e-mail, form, stores) stays one tap away.
    help ? { href: `/${locale}/contact`, label: t.contact, icon: <Mail /> } : { href: `/${locale}/contact`, label: t.help, icon: <LifeBuoy /> },
    { href: `/${locale}/privacy`, label: t.privacy, icon: <ShieldCheck /> },
    { href: `/${locale}/terms`, label: t.terms, icon: <FileText /> },
    // Partners also agreed to the partner terms (AC-T11).
    ...(profile.role === "mechanic" ? [{ href: `/${locale}/partner-terms`, label: t.partnerTerms, icon: <FileText /> }] : []),
  ];

  return (
    // From lg: two balanced columns — the header card, Your account and Language on the left; Messages
    // from GharCare, Help & legal and Sign out on the right; Notifications on the side given by
    // notificationsSide — so neither side is left empty.
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <div className="min-w-0 space-y-6">
        <section
          aria-labelledby="profile-name"
          className="overflow-hidden rounded-(--radius-xl) border border-border bg-surface shadow-(--shadow-card)"
          data-testid="profile-card"
        >
          <div aria-hidden="true" className="h-20 bg-navy-100" />
          <div className="-mt-12 space-y-4 px-4 pb-5 text-center">
            <AvatarPicker src={avatarSrc} name={name} t={t} />
            <div className="space-y-1">
              <h2 id="profile-name" className="font-heading text-xl font-bold break-words text-ink">
                {name || phone}
              </h2>
              <p className="text-ink-muted" dir="ltr" data-testid="profile-phone">
                {phone}
              </p>
              <p className="text-sm text-ink-muted">{fmt(t.memberSince, { date: formatMonthIST(profile.createdAt, locale) })}</p>
            </div>
            <NameForm defaultName={profile.fullName ?? ""} t={t}>
              <div className="space-y-0.5 border-t border-border pt-3">
                <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-ink">
                  <Lock aria-hidden="true" className="size-4 text-ink-muted" />
                  {t.phoneLabel}
                  <span className="font-normal" dir="ltr">
                    {phone}
                  </span>
                </p>
                <p className="text-sm text-ink-muted">{t.phoneHelp}</p>
              </div>
            </NameForm>
          </div>
        </section>

        {accountLinks.length > 0 ? (
          <Section id="profile-account" title={t.accountTitle}>
            <ul className={LIST}>
              {accountLinks.map((row) => (
                <li key={row.href}>
                  <Row {...row} />
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {notificationsSide === "right" ? blockedPeople : null}

        <Section id="profile-language" title={t.languageTitle}>
          <div className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <LanguageForm current={profile.preferredLocale} path={path} t={t} />
            <p className="text-sm text-ink-muted">{t.languageHelp}</p>
          </div>
        </Section>

        {notificationsSide === "left" ? notifications : null}
      </div>

      <div className="min-w-0 space-y-6">
        {notificationsSide === "right" ? notifications : null}
        {messageChoices}
        {notificationsSide === "left" ? blockedPeople : null}

        <Section id="profile-help" title={t.helpTitle}>
          <ul className={LIST}>
            {help ? <li>{help}</li> : null}
            {legal.map((row) => (
              <li key={row.href}>
                <Row {...row} />
              </li>
            ))}
          </ul>
        </Section>

        <div className="grid grid-cols-1 gap-2 rounded-(--radius-lg) border border-border bg-surface p-2 sm:grid-cols-2">
          <SignOutButton locale={locale} label={t.signOut} block />
          <DeleteAccountLink {...deleteLink} />
        </div>
      </div>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="text-lg font-bold text-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({ href, label, hint, icon, testId }: ProfileRow) {
  return (
    <Link href={href} prefetch={false} className="flex min-h-12 items-center gap-3 px-4 py-3 text-ink hover:bg-navy-50" data-testid={testId}>
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-md bg-navy-50 text-navy-700 [&_svg]:size-5">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{label}</span>
        {hint ? <span className="block text-sm text-ink-muted">{hint}</span> : null}
      </span>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-subtle" />
    </Link>
  );
}
