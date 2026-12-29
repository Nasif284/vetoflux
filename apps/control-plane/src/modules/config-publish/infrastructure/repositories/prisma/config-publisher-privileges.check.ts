import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import { DatabaseRoleError } from "../../../../../shared/infrastructure/prisma/database-role.check.ts";

interface IPrivilegeRow {
  can_read_keys: boolean;
  can_finish: boolean;
}

export async function checkConfigPublisherPrivileges(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<IPrivilegeRow[]>`
    SELECT has_column_privilege(current_user, 'agent_keys', 'key_hash', 'SELECT') AS can_read_keys,
           has_column_privilege(current_user, 'config_publications', 'redis_status', 'UPDATE')
             AS can_finish`;
  const row = rows[0];
  if (row === undefined || !row.can_read_keys || !row.can_finish) {
    throw new DatabaseRoleError(
      "Database role check failed: the login cannot read key hashes and finish publications",
    );
  }
}
