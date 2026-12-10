import { redirect } from "next/navigation";
import { getLocale } from "@/lib/i18n/dictionaries";

/** Website (AC-T10): opens on the home page editor. */
export default async function AdminWebsitePage() {
  redirect(`/${await getLocale()}/admin/website/home`);
}
