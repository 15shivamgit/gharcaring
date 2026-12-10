import { redirect } from "next/navigation";
import { getLocale } from "@/lib/i18n/dictionaries";

/** Website (AC-T09): the media library is its first screen; blocks and pages come with AC-T10. */
export default async function AdminWebsitePage() {
  redirect(`/${await getLocale()}/admin/website/media`);
}
