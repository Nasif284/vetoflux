import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { IActivePolicyRepository } from "../../application/ports/repositories/active-policy.repository.port.ts";
import { PolicyVersionId } from "../../domain/value-objects/policy-version-id.value-object.ts";

export class PrismaActivePolicyRepository implements IActivePolicyRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findActiveVersionId(workspaceId: WorkspaceId): Promise<PolicyVersionId | null> {
    const row = await this.#tx.workspace.findUnique({
      where: { id: workspaceId.value },
      select: { activePolicyVersionId: true },
    });
    if (row === null) {
      throw new Error("The workspace of the policy was not found.");
    }
    return row.activePolicyVersionId === null
      ? null
      : PolicyVersionId.create(row.activePolicyVersionId);
  }

  async activate(versionId: PolicyVersionId): Promise<void> {
    // Security: s4_app cannot write the column; the function accepts only a published version.
    await this.#tx.$executeRaw`SELECT policies_activate_version(${versionId.value}::uuid)`;
  }
}
