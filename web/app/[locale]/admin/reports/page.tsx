import { redirect } from "next/navigation";
import { getLocale } from "@/lib/i18n/dictionaries";

/** Reports (P8-T14): the sidebar's item opens the funnel. */
export default async function AdminReportsPage() {
  redirect(`/${await getLocale()}/admin/reports/funnel`);
}
