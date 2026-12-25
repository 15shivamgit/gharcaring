import { draftMode } from "next/headers";
import { Eye } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";

/**
 * Website preview (AC-T10, 09 §7.2): in Draft Mode the public pages show unpublished CMS drafts;
 * this bar says so and leaves the preview (a POST back to the same page). Only staff with
 * `cms.edit` can turn Draft Mode on (app/api/cms/preview). Render inside <Suspense>.
 */
export async function PreviewBar({ t }: { t: Messages["preview"] }) {
  const { isEnabled } = await draftMode();
  if (!isEnabled) return null;
  return (
    <div role="status" className="sticky top-0 z-50 border-b border-amber-800/20 bg-amber-100 text-amber-800" data-testid="preview-bar">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm md:px-6">
        <p className="flex items-center gap-2 font-semibold">
          <Eye aria-hidden="true" className="size-4 shrink-0" />
          {t.on}
        </p>
        <form method="post" action="/api/cms/preview/exit">
          <button type="submit" className="rounded-md px-2 py-1 font-semibold underline underline-offset-2 hover:bg-amber-800/10">
            {t.exit}
          </button>
        </form>
      </div>
    </div>
  );
}
