/**
 * Database connection string (server only — ADR-030).
 * Returns null until configured, so the app still builds and runs without a database.
 */
export function getDatabaseUrl(): string | null {
  const url = process.env.DATABASE_URL;
  return url && url.startsWith("mysql://") ? url : null;
}
