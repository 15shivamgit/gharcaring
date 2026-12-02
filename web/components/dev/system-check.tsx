import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";

/** Dev-only check that the app can reach MySQL (P0-T04, ADR-030). */
export async function SystemCheck() {
  const db = getDb();
  if (!db) {
    return (
      <p className="text-sm text-amber-800">
        Database not configured — set DATABASE_URL in web/.env.local and run pnpm db:up.
      </p>
    );
  }
  let info: { version: string; charset: string } | undefined;
  let errorMessage: string | null = null;
  try {
    const [rows] = await db.execute(
      sql`select version() as version, @@character_set_database as charset`,
    );
    info = (rows as unknown as { version: string; charset: string }[])[0];
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : String(error);
  }

  if (errorMessage) {
    return <p className="text-sm text-red-600">Database error: {errorMessage}</p>;
  }
  return (
    <p className="text-sm text-green-700">
      ✓ Connected — MySQL {info?.version} ({info?.charset})
    </p>
  );
}
