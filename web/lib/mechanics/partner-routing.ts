import "server-only";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/guards";
import type { AppSession } from "@/lib/auth/session";
import { getOwnApplication, getOwnMechanicStatus, type OwnApplication } from "@/lib/data/mechanics";
import type { MechanicStatus } from "@/lib/db/schema/enums";
import { isEditable, partnerPath } from "./application";

/*
 * Partner routing by application status (P3-T04, 08-screens §1.4). Each partner screen asks for
 * the statuses it serves and sends everyone else to their own screen (`partnerPath`). First of
 * all, a mechanic who hasn't picked the app language yet goes to the picker (FR-M-17, P3-T12).
 */

/** The first-launch language picker. */
export const languagePickerPath = (locale: string) => `/${locale}/partner/language`;

/** The picker itself: only until the mechanic has chosen; afterwards it's the partner home. */
export async function languagePickerSession(locale: string): Promise<AppSession> {
  const session = await requireRole("mechanic", locale);
  if (session.profile.localeChosenAt) redirect(`/${locale}/partner`);
  return session;
}

/** Any partner screen except the picker itself: a mechanic who has chosen their language. */
async function requireMechanic(locale: string): Promise<AppSession> {
  const session = await requireRole("mechanic", locale);
  if (!session.profile.localeChosenAt) redirect(languagePickerPath(locale));
  return session;
}

/** Partner home, jobs, earnings, profile: approved partners only. */
export async function requireApprovedPartner(locale: string): Promise<AppSession> {
  const session = await requireMechanic(locale);
  const status = await getOwnMechanicStatus(session.actor);
  if (status !== "approved") redirect(partnerPath(status, locale));
  return session;
}

/** The registration wizard (P3-T02/T03): draft or rejected applications only. */
export async function editableApplication(locale: string): Promise<OwnApplication> {
  const session = await requireMechanic(locale);
  const application = await getOwnApplication(session.actor);
  if (!isEditable(application.status)) redirect(partnerPath(application.status, locale));
  return application;
}

const STATUS_SCREEN: readonly MechanicStatus[] = ["pending_review", "rejected", "suspended"];

/** The status screen: under review, rejected or suspended. */
export async function statusScreenApplication(locale: string): Promise<OwnApplication> {
  const session = await requireMechanic(locale);
  const application = await getOwnApplication(session.actor);
  if (!STATUS_SCREEN.includes(application.status)) redirect(partnerPath(application.status, locale));
  return application;
}
