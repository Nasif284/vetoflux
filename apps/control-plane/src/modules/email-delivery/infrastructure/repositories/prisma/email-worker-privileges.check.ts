import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import { DatabaseRoleError } from "../../../../../shared/infrastructure/prisma/database-role.check.ts";

interface IPrivilegeRow {
  can_select: boolean;
  can_update: boolean;
}

export async function checkEmailWorkerPrivileges(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<IPrivilegeRow[]>`
    SELECT has_table_privilege(current_user, 'email_outbox', 'SELECT') AS can_select,
           has_any_column_privilege(current_user, 'email_outbox', 'UPDATE') AS can_update`;
  const row = rows[0];
  if (row === undefined || !row.can_select || !row.can_update) {
    throw new DatabaseRoleError(
      "Database role check failed: the login cannot read and update email_outbox",
    );
  }
}
