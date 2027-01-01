import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PolicyRule } from "../../../domain/entities/policy-rule.entity.ts";
import type { PolicyVersionId } from "../../../domain/value-objects/policy-version-id.value-object.ts";

export interface IPolicyRuleRepository {
  /** In no particular order. */
  listOf(workspaceId: WorkspaceId, versionId: PolicyVersionId): Promise<PolicyRule[]>;

  replaceAll(
    workspaceId: WorkspaceId,
    versionId: PolicyVersionId,
    rules: readonly PolicyRule[],
  ): Promise<void>;
}
