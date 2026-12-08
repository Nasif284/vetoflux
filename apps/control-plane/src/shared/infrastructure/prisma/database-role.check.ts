import type { PrismaClient } from "../../../generated/prisma/client.ts";

/** The login could bypass row-level security; the service must not start or turn ready. */
export class DatabaseRoleError extends Error {
  override readonly name = "DatabaseRoleError";
}

interface RoleRow {
  rolsuper: boolean;
  rolbypassrls: boolean;
  owned_tables: bigint;
}

/**
 * Refuses to start unless the login is subject to row-level security: not a superuser, no
 * BYPASSRLS and owner of no table in `public` (owners bypass RLS). See s4-foundation §4.11.
 */
export async function checkDatabaseRole(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<RoleRow[]>`
    SELECT r.rolsuper, r.rolbypassrls,
           (SELECT count(*) FROM pg_tables t
             WHERE t.schemaname = 'public' AND t.tableowner = current_user) AS owned_tables
      FROM pg_roles r
     WHERE r.rolname = current_user`;
  const role = rows[0];
  if (role === undefined) {
    throw new Error("Database role check failed: current_user not found in pg_roles");
  }
  const problems: string[] = [];
  if (role.rolsuper) problems.push("the login is a superuser");
  if (role.rolbypassrls) problems.push("the login has BYPASSRLS");
  if (role.owned_tables > 0n) problems.push("the login owns tables in public");
  if (problems.length > 0) {
    // Security: names the reason only; never the URL or password.
    throw new DatabaseRoleError(`Database role check failed: ${problems.join("; ")}`);
  }
}
