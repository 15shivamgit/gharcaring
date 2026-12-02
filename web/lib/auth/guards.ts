import "server-only";

export type AppRole = "customer" | "mechanic" | "admin";

/**
 * Placeholder role guard (P0-T06). The real implementation in P1-T05 reads the
 * Better Auth session + profile (ADR-030) and redirects to login or the correct home.
 * Until login exists, every surface stays open for layout development.
 */
export async function requireRole(_role: AppRole): Promise<void> {
  // Intentionally empty until P1-T05.
}
