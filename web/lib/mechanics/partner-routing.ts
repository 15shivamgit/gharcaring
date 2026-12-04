import "server-only";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/guards";
import type { AppSession } from "@/lib/auth/session";
import { getOwnApplication, getOwnMechanicStatus, type OwnApplication } from "@/lib/data/mechanics";
import type { MechanicStatus } from "@/lib/db/schema/enums";
import { isEditable, partnerPath } from "./application";

/*
 * Partner routing by application status (P3-T04, 08-screens §1.4). Each partner screen asks for
 * the statuses it serves and sends everyone else to their own screen (`partnerPath`).
 */

/** Partner home, jobs, earnings, profile: approved partners only. */
export async function requireApprovedPartner(locale: string): Promise<AppSession> {
  const session = await requireRole("mechanic", locale);
  const status = await getOwnMechanicStatus(session.actor);
  if (status !== "approved") redirect(partnerPath(status, locale));
  return session;
}

/** The registration wizard (P3-T02/T03): draft or rejected applications only. */
export async function editableApplication(locale: string): Promise<OwnApplication> {
  const session = await requireRole("mechanic", locale);
  const application = await getOwnApplication(session.actor);
  if (!isEditable(application.status)) redirect(partnerPath(application.status, locale));
  return application;
}

const STATUS_SCREEN: readonly MechanicStatus[] = ["pending_review", "rejected", "suspended"];

/** The status screen: under review, rejected or suspended. */
export async function statusScreenApplication(locale: string): Promise<OwnApplication> {
  const session = await requireRole("mechanic", locale);
  const application = await getOwnApplication(session.actor);
  if (!STATUS_SCREEN.includes(application.status)) redirect(partnerPath(application.status, locale));
  return application;
}
