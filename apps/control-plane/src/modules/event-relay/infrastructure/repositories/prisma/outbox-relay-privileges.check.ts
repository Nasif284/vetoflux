import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import { DatabaseRoleError } from "../../../../../shared/infrastructure/prisma/database-role.check.ts";

interface IPrivilegeRow {
  can_read_events: boolean;
  can_mark_sent: boolean;
}

export async function checkOutboxRelayPrivileges(
  prisma: PrismaClient,
): Promise<void> {
  const rows = await prisma.$queryRaw<IPrivilegeRow[]>`
    SELECT has_column_privilege(current_user, 'outbox_events', 'payload', 'SELECT')
             AS can_read_events,
           has_column_privilege(current_user, 'outbox_events', 'published_at', 'UPDATE')
             AS can_mark_sent`;
  const row = rows[0];
  if (row === undefined || !row.can_read_events || !row.can_mark_sent) {
    throw new DatabaseRoleError(
      "Database role check failed: the login cannot read outbox events and mark them as sent",
    );
  }
}
