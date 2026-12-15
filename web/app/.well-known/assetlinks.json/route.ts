import { connection } from "next/server";
import { assetLinks } from "@/lib/twa/asset-links";

/**
 * Digital Asset Links for the Play Store apps (P7-T11, 02-architecture §5.1). Read per request, so
 * the fingerprints set in hPanel take effect without a rebuild. No fingerprint → `[]` (the app then
 * opens with a browser bar).
 */
export async function GET() {
  await connection();
  return Response.json(assetLinks(), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
