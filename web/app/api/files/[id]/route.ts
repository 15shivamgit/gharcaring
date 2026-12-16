import type { NextRequest } from "next/server";
import { canReadFile, findFile, isPublicKind } from "@/lib/data/files";
import { readStoredFile } from "@/lib/files/storage";
import { getActiveSession } from "@/lib/auth/session";

/**
 * The only way to read an uploaded file (03-data-model §6). Public kinds (avatars, site media)
 * never change under the same id, so they are cached for a year; everything else is
 * `private, no-store` and needs a session that passes the kind's read rule.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/files/[id]">) {
  const { id } = await ctx.params;
  const file = await findFile(id);
  if (!file) return notFound();

  const isPublic = isPublicKind(file.kind);
  if (!isPublic) {
    const session = await getActiveSession();
    // Same answer as "not found" so ids of private files can't be probed.
    if (!(await canReadFile(session?.actor ?? null, file))) return notFound();
  }

  const bytes = await readStoredFile(file.path);
  if (!bytes) return notFound();

  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": file.mime,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": isPublic ? "public, max-age=31536000, immutable" : "private, no-store",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

function notFound() {
  return new Response("Not found", {
    status: 404,
    headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
  });
}
