import "server-only";
import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { getApplicationForAdmin, type OwnApplication } from "@/lib/data/mechanics";
import { isAppError } from "@/lib/errors";
import { isEditable } from "@/lib/mechanics/application";

/**
 * Staff registering a mechanic (P3-T14): the application they are filling in. Unknown id → 404;
 * once submitted (or approved) the wizard is closed and the partner page opens instead.
 */
export async function assistedApplication(locale: string, mechanicId: string): Promise<OwnApplication> {
  const session = await requirePermission("partner.onboard_assisted", locale); // session first: keeps the build away from the DB
  let application: OwnApplication;
  try {
    application = await getApplicationForAdmin(session.actor, mechanicId);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  if (!isEditable(application.status)) redirect(`/${locale}/admin/partners/${mechanicId}`);
  return application;
}
