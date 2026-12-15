import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getAnnouncement } from "@/lib/cms/cached";
import { AnnouncementRotator } from "@/components/shared/announcement-rotator";

/** The website's announcement bar (AC-T22, 09 §7.13): nothing when there are no lines. */
export async function AnnouncementBar() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const lines = await getAnnouncement(locale);
  if (lines.length === 0) return null;
  return <AnnouncementRotator lines={lines} t={t.announcement} />;
}
