import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { IGrantableToolRepository } from "../../application/ports/repositories/grantable-tool.repository.port.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";

export class PrismaGrantableToolRepository implements IGrantableToolRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async missingNames(upstreamId: UpstreamId, names: readonly string[]): Promise<string[]> {
    const rows = await this.#tx.$queryRaw<{ missing: string[] }[]>`
      SELECT upstreams_tool_names_missing(${upstreamId.value}::uuid, ${[...names]}::text[])
        AS missing`;
    const missing = rows[0]?.missing;
    // Security: an answer we cannot read must not pass as "nothing is missing".
    if (!Array.isArray(missing)) {
      throw new Error("The list of missing tool names is missing.");
    }
    return missing;
  }
}
