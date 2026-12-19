import { revalidateTag } from "next/cache";
import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { publishDuePages } from "@/lib/services/cms";

/**
 * Hostinger cron, every 5 minutes (AC-T11, 09 §7.3): publishes the content pages whose scheduled
 * time has come. `x-cron-secret` required. Route handlers can't use updateTag, so the tags are
 * expired at once with `revalidateTag(tag, { expire: 0 })`. Answers `{ published }`.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  const published = await runCronJob("cms-publish", async () => {
    const { published, tags } = await publishDuePages();
    for (const tag of tags) revalidateTag(tag, { expire: 0 });
    if (published) console.info(`[cms] cron published ${published} → expired cache tag ${tags.join(", ")}`);
    return published;
  });
  return json({ published }, 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
