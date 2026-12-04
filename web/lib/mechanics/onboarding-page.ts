import "server-only";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/guards";
import { getOwnApplication, type OwnApplication } from "@/lib/data/mechanics";
import { isEditable } from "./application";

/**
 * For the registration wizard pages (P3-T02): the signed-in mechanic's application, or a
 * redirect when it can't be edited any more (under review / approved / suspended → partner
 * home; P3-T04 sends those to the status screen).
 */
export async function editableApplication(locale: string): Promise<OwnApplication> {
  const session = await requireRole("mechanic", locale);
  const application = await getOwnApplication(session.actor);
  if (!isEditable(application.status)) redirect(`/${locale}/partner`);
  return application;
}
