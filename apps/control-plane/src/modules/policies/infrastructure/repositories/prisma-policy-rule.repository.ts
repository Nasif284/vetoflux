import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { IPolicyRuleRepository } from "../../application/ports/repositories/policy-rule.repository.port.ts";
import type { PolicyRule } from "../../domain/entities/policy-rule.entity.ts";
import type { PolicyVersionId } from "../../domain/value-objects/policy-version-id.value-object.ts";
import { PolicyRuleMapper } from "./mappers/policy-rule.mapper.ts";

export class PrismaPolicyRuleRepository implements IPolicyRuleRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async listOf(workspaceId: WorkspaceId, versionId: PolicyVersionId): Promise<PolicyRule[]> {
    const rows = await this.#tx.policyRule.findMany({
      where: {
        workspaceId: workspaceId.value,
        policyVersionId: versionId.value,
      },
    });
    return rows.map((row) => PolicyRuleMapper.toDomain(row));
  }

  async replaceAll(
    workspaceId: WorkspaceId,
    versionId: PolicyVersionId,
    rules: readonly PolicyRule[],
  ): Promise<void> {
    await this.#tx.policyRule.deleteMany({
      where: {
        workspaceId: workspaceId.value,
        policyVersionId: versionId.value,
      },
    });
    if (rules.length === 0) {
      return;
    }
    await this.#tx.policyRule.createMany({
      data: rules.map((rule) => ({
        id: rule.id,
        workspaceId: workspaceId.value,
        policyVersionId: versionId.value,
        ruleKey: rule.key.value,
        name: rule.name,
        description: rule.description,
        priority: rule.priority,
        expression: rule.expression.value,
        action: rule.action,
        approvalRoute: rule.approvalRoute?.value ?? null,
        agentMessage: rule.agentMessage?.value ?? null,
        templateId: rule.templateId?.value ?? null,
        isEnabled: rule.isEnabled,
      })),
    });
  }
}
