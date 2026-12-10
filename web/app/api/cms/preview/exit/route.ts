import { draftMode } from "next/headers";
import type { NextRequest } from "next/server";
import { previewPath } from "@/lib/cms/preview";

/**
 * Leaves the website preview (AC-T09): turns Draft Mode off and goes back to the page (a form
 * POST from the preview bar, AC-T10). Anyone may leave; an unknown path goes to the home page.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const path = previewPath(form?.get("path") ?? request.nextUrl.searchParams.get("path")) ?? "/en";
  (await draftMode()).disable();
  return new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store" } });
}
