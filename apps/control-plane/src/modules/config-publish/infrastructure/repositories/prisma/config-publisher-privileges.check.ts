import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import { DatabaseRoleError } from "../../../../../shared/infrastructure/prisma/database-role.check.ts";

interface IPrivilegeRow {
  can_read_keys: boolean;
  can_finish: boolean;
  can_read_policies: boolean;
}

export async function checkConfigPublisherPrivileges(
  prisma: Pick<PrismaClient, "$queryRaw">,
): Promise<void> {
  const rows = await prisma.$queryRaw<IPrivilegeRow[]>`
    SELECT has_column_privilege(current_user, 'agent_keys', 'key_hash', 'SELECT') AS can_read_keys,
           has_column_privilege(current_user, 'config_publications', 'redis_status', 'UPDATE')
             AS can_finish,
           has_column_privilege(current_user, 'policy_versions', 'compiled_bundle', 'SELECT')
             AS can_read_policies`;
  const row = rows[0];
  if (row === undefined || !row.can_read_keys || !row.can_finish || !row.can_read_policies) {
    throw new DatabaseRoleError(
      "Database role check failed: the login cannot read key hashes and policies and finish publications",
    );
  }
}
