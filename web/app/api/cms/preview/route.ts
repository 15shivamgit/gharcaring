import { draftMode } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { previewPath } from "@/lib/cms/preview";

/**
 * Website preview (AC-T09, 09 §7.3): `GET /api/cms/preview?path=/en/...` turns Draft Mode on for
 * a staff member with `cms.edit` and opens the page with its drafts. Everyone else gets 401/403
 * and no Draft Mode cookie, so drafts are never shown to visitors. The path must be an internal
 * path with a locale (no open redirect). POST /api/cms/preview/exit turns it off.
 */
export async function GET(request: NextRequest) {
  const path = previewPath(request.nextUrl.searchParams.get("path"));
  if (!path) return text("Bad preview path", 400);
  const session = await getSession();
  if (!session) return text("Sign in to preview", 401);
  if (!hasPermission(session.actor, "cms.edit")) return text("Not allowed", 403);
  (await draftMode()).enable();
  redirect(path);
}

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });
}
