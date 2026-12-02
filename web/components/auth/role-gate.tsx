import { requireRole, type AppRole } from "@/lib/auth/guards";

/**
 * Renders a surface's pages only for the right, fully onboarded role.
 * Use inside <Suspense> in the surface layout (it reads cookies — cacheComponents).
 */
export async function RoleGate({
  role,
  locale,
  children,
}: {
  role: AppRole;
  locale: string;
  children: React.ReactNode;
}) {
  await requireRole(role, locale);
  return <>{children}</>;
}
