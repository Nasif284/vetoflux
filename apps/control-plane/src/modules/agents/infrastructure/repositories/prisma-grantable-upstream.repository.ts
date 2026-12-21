import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  GrantableUpstream,
  GrantableUpstreamRepository,
} from "../../application/ports/repositories/grantable-upstream.repository.port.ts";
import { GRANTABLE_UPSTREAM_KIND_VALUES } from "../../domain/enums/grantable-upstream-kind.enum.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import { oneOf } from "./mappers/stored-value.ts";

// upstreams belongs to the upstreams module: read it only through its SQL function (spec §3.1).
export class PrismaGrantableUpstreamRepository implements GrantableUpstreamRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  // The function takes the workspace from the transaction's RLS context, set to the same id.
  async lockForGrant(
    _workspaceId: WorkspaceId,
    upstreamId: UpstreamId,
  ): Promise<GrantableUpstream | null> {
    // Security: FOR SHARE inside the function, so ArchiveUpstream's FOR UPDATE waits for us.
    const rows = await this.#tx.$queryRaw<{ kind: string; name: string }[]>`
      SELECT kind, name FROM upstreams_lock_for_grant(${upstreamId.value}::uuid)`;
    const [row] = rows;
    if (row === undefined) {
      return null;
    }
    return { kind: oneOf(GRANTABLE_UPSTREAM_KIND_VALUES, row.kind, "kind"), name: row.name };
  }
}
