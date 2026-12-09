import type { PrismaClient } from "../../../generated/prisma/client.ts";

/** The login could bypass row-level security; the service must not start or turn ready. */
export class DatabaseRoleError extends Error {
  override readonly name = "DatabaseRoleError";
}

interface RoleRow {
  rolsuper: boolean;
  rolbypassrls: boolean;
  owned_tables: bigint;
  can_create_temp: boolean;
}

/**
 * Refuses to start unless the login is subject to row-level security: not a superuser, no
 * BYPASSRLS, no rights of any table owner (owners bypass RLS), and no TEMP right on the database.
 * See s4-foundation §4.11.
 */
export async function checkDatabaseRole(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<RoleRow[]>`
    SELECT r.rolsuper, r.rolbypassrls,
           (SELECT count(*) FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relkind IN ('r', 'p')
               AND n.nspname NOT IN ('pg_catalog', 'information_schema')
               AND n.nspname NOT LIKE 'pg_toast%'
               -- Security: a member of the owning role counts as an owner, so it skips RLS too.
               AND pg_has_role(current_user, c.relowner, 'USAGE')) AS owned_tables,
           has_database_privilege(current_user, current_database(), 'TEMP') AS can_create_temp
      FROM pg_roles r
     WHERE r.rolname = current_user`;
  const role = rows[0];
  if (role === undefined) {
    throw new Error("Database role check failed: current_user not found in pg_roles");
  }
  const problems: string[] = [];
  if (role.rolsuper) problems.push("the login is a superuser");
  if (role.rolbypassrls) problems.push("the login has BYPASSRLS");
  if (role.owned_tables > 0n) problems.push("the login owns tables or has a table owner's rights");
  // Security: temporary objects can shadow types inside SECURITY DEFINER functions, a route to the
  // owner's rights; the infrastructure revokes TEMP from PUBLIC on every service database.
  if (role.can_create_temp) problems.push("the login can create temporary objects");
  if (problems.length > 0) {
    // Security: names the reason only; never the URL or password.
    throw new DatabaseRoleError(`Database role check failed: ${problems.join("; ")}`);
  }
}
