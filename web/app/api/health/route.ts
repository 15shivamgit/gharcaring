import { connection } from "next/server";

/** Uptime check (guides/07 §6). Always rendered at request time. */
export async function GET() {
  await connection();
  return Response.json({
    ok: true,
    service: "gharcare-web",
    version: process.env.APP_VERSION ?? "dev",
    time: new Date().toISOString(),
  });
}
