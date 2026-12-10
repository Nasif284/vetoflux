import type { PrismaClient } from "../../../../generated/prisma/client.ts";
import { DatabaseRoleError } from "../../../../shared/infrastructure/prisma/database-role.check.ts";

interface PrivilegeRow {
  can_select: boolean;
  can_update: boolean;
}

/**
 * Refuses to start unless the login can read and update `email_outbox` (the s4_system login).
 * Security: the API's s4_app login passes checkDatabaseRole but can only insert emails; given
 * it by mistake, the worker would run and silently send nothing.
 */
export async function checkEmailWorkerPrivileges(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<PrivilegeRow[]>`
    SELECT has_table_privilege(current_user, 'email_outbox', 'SELECT') AS can_select,
           -- The migration grants UPDATE on the delivery columns only, not the whole table.
           has_any_column_privilege(current_user, 'email_outbox', 'UPDATE') AS can_update`;
  const row = rows[0];
  if (row === undefined || !row.can_select || !row.can_update) {
    // Names the reason only; never the URL or password.
    throw new DatabaseRoleError(
      "Database role check failed: the login cannot read and update email_outbox",
    );
  }
}
