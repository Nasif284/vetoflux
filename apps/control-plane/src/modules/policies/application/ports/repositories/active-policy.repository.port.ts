import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PolicyVersionId } from "../../../domain/value-objects/policy-version-id.value-object.ts";

export interface IActivePolicyRepository {
  /** Null while nothing was ever published. */
  findActiveVersionId(workspaceId: WorkspaceId): Promise<PolicyVersionId | null>;

  /** Makes a published version of the workspace in context active; throws for any other. */
  activate(versionId: PolicyVersionId): Promise<void>;
}
