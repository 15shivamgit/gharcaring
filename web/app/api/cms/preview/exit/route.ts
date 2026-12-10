import { draftMode } from "next/headers";
import type { NextRequest } from "next/server";
import { previewPath } from "@/lib/cms/preview";

/**
 * Leaves the website preview (AC-T09): turns Draft Mode off and goes back to the page — the form
 * field `path`, else the page the preview bar's form was on (AC-T10). Anyone may leave; an unknown
 * path goes to the home page.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const path = previewPath(form?.get("path") ?? request.nextUrl.searchParams.get("path")) ?? previewPath(refererPath(request)) ?? "/en";
  (await draftMode()).disable();
  return new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store" } });
}

/** The path of the page that sent the form, when it is this site. */
function refererPath(request: NextRequest): string | null {
  const referer = request.headers.get("referer");
  if (!referer) return null;
  try {
    const url = new URL(referer);
    return url.origin === request.nextUrl.origin ? `${url.pathname}${url.search}` : null;
  } catch {
    return null;
  }
}
