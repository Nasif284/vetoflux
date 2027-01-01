import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PolicyVersion } from "../../../domain/entities/policy-version.entity.ts";
import type { CompiledPolicy } from "../../../domain/value-objects/compiled-policy.value-object.ts";
import type { PolicyVersionId } from "../../../domain/value-objects/policy-version-id.value-object.ts";
import type { PolicyVersionNo } from "../../../domain/value-objects/policy-version-no.value-object.ts";

export interface INewDraft {
  id: PolicyVersionId;
  workspaceId: WorkspaceId;
  createdBy: UserId;
  now: Date;
}

export interface IPolicyVersionsPage {
  items: PolicyVersion[];
  totalItems: number;
}

export interface IPolicyVersionRepository {
  /** Takes the next free number; waits for a running publish; throws when a draft exists. */
  insertDraft(draft: INewDraft): Promise<PolicyVersion>;

  findById(workspaceId: WorkspaceId, id: PolicyVersionId): Promise<PolicyVersion | null>;

  findByNumber(workspaceId: WorkspaceId, versionNo: PolicyVersionNo): Promise<PolicyVersion | null>;

  /** The version the workspace points at; null while nothing was ever published. */
  findActive(workspaceId: WorkspaceId): Promise<PolicyVersion | null>;

  /** In every status, newest first. */
  listPage(workspaceId: WorkspaceId, pagination: Pagination): Promise<IPolicyVersionsPage>;

  findDraft(workspaceId: WorkspaceId): Promise<PolicyVersion | null>;

  findDraftForUpdate(workspaceId: WorkspaceId): Promise<PolicyVersion | null>;

  /** Saves a version that was a draft; without `validatedAt` the compiled bundle is removed. */
  updateDraft(version: PolicyVersion): Promise<void>;

  /** Stores the bundle of a validated draft; throws when the draft was edited since. */
  saveValidation(version: PolicyVersion, policy: CompiledPolicy): Promise<void>;

  /** Moves the published version, if any, to superseded; comes before `publishDraft`. */
  supersedePublished(workspaceId: WorkspaceId): Promise<void>;

  /** Saves a draft that was just published; throws when it was edited or never validated. */
  publishDraft(version: PolicyVersion): Promise<void>;
}
