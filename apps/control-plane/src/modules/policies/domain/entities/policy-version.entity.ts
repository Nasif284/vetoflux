import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { PolicyStatuses, type PolicyStatus } from "../enums/policy-status.enum.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";
import type { ChangeNote } from "../value-objects/change-note.value-object.ts";
import type { PolicyVersionId } from "../value-objects/policy-version-id.value-object.ts";
import type { PolicyVersionNo } from "../value-objects/policy-version-no.value-object.ts";

const COPYABLE: readonly PolicyStatus[] = [PolicyStatuses.PUBLISHED, PolicyStatuses.SUPERSEDED];

export interface IPolicyVersionBase {
  id: PolicyVersionId;
  versionNo: PolicyVersionNo;
}

interface IPolicyVersionState {
  id: PolicyVersionId;
  workspaceId: WorkspaceId;
  versionNo: PolicyVersionNo;
  status: PolicyStatus;
  basedOn: IPolicyVersionBase | null;
  changeNote: ChangeNote | null;
  validatedAt: Date | null;
  publishedBy: UserId | null;
  publishedAt: Date | null;
  createdBy: UserId | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface IStartDraftInput {
  id: PolicyVersionId;
  workspaceId: WorkspaceId;
  versionNo: PolicyVersionNo;
  /** Above every version of earlier drafts, so an old number never fits another draft. */
  version: number;
  createdBy: UserId;
  now: Date;
}

export interface IPublishInput {
  changeNote: ChangeNote;
  publishedBy: UserId;
  now: Date;
}

export type RestorePolicyVersionInput = IPolicyVersionState;

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

export class PolicyVersion {
  readonly #state: IPolicyVersionState;

  private constructor(state: IPolicyVersionState) {
    this.#state = state;
  }

  static startDraft(input: IStartDraftInput): PolicyVersion {
    return new PolicyVersion({
      id: input.id,
      workspaceId: input.workspaceId,
      versionNo: input.versionNo,
      status: PolicyStatuses.DRAFT,
      basedOn: null,
      changeNote: null,
      validatedAt: null,
      publishedBy: null,
      publishedAt: null,
      createdBy: input.createdBy,
      createdAt: copyDate(input.now),
      updatedAt: copyDate(input.now),
      version: input.version,
    });
  }

  static restore(input: RestorePolicyVersionInput): PolicyVersion {
    return new PolicyVersion({
      ...input,
      validatedAt: copyDate(input.validatedAt),
      publishedAt: copyDate(input.publishedAt),
      createdAt: copyDate(input.createdAt),
      updatedAt: copyDate(input.updatedAt),
    });
  }

  get id(): PolicyVersionId {
    return this.#state.id;
  }

  get workspaceId(): WorkspaceId {
    return this.#state.workspaceId;
  }

  get versionNo(): PolicyVersionNo {
    return this.#state.versionNo;
  }

  get status(): PolicyStatus {
    return this.#state.status;
  }

  get basedOn(): IPolicyVersionBase | null {
    return this.#state.basedOn;
  }

  get changeNote(): ChangeNote | null {
    return this.#state.changeNote;
  }

  get validatedAt(): Date | null {
    return copyDate(this.#state.validatedAt);
  }

  get publishedBy(): UserId | null {
    return this.#state.publishedBy;
  }

  get publishedAt(): Date | null {
    return copyDate(this.#state.publishedAt);
  }

  get createdBy(): UserId | null {
    return this.#state.createdBy;
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  get updatedAt(): Date {
    return copyDate(this.#state.updatedAt);
  }

  /** Raised by each edit of the rules and each new draft; validating does not raise it. */
  get version(): number {
    return this.#state.version;
  }

  basedOnVersion(source: PolicyVersion): void {
    this.#assertDraft();
    if (!COPYABLE.includes(source.status)) {
      throw PoliciesErrors.versionNotFound();
    }
    this.#state.basedOn = { id: source.id, versionNo: source.versionNo };
  }

  assertVersion(expected: number): void {
    if (expected !== this.#state.version) {
      throw PoliciesErrors.versionConflict();
    }
  }

  recordEdit(now: Date): void {
    this.#assertDraft();
    // Security: S2 checked the old rules, so the new ones need their own validation.
    this.#state.validatedAt = null;
    this.#state.version += 1;
    this.#state.updatedAt = copyDate(now);
  }

  recordValidation(now: Date): void {
    this.#assertDraft();
    this.#state.validatedAt = copyDate(now);
    this.#state.updatedAt = copyDate(now);
  }

  discard(now: Date): void {
    this.#assertDraft();
    this.#state.status = PolicyStatuses.DISCARDED;
    this.#state.updatedAt = copyDate(now);
  }

  publish({ changeNote, publishedBy, now }: IPublishInput): void {
    this.#assertDraft();
    // Security: nothing goes live that S2 did not check since the last edit.
    if (this.#state.validatedAt === null) {
      throw PoliciesErrors.draftNotValidated();
    }
    this.#state.status = PolicyStatuses.PUBLISHED;
    this.#state.changeNote = changeNote;
    this.#state.publishedBy = publishedBy;
    this.#state.publishedAt = copyDate(now);
    this.#state.updatedAt = copyDate(now);
  }

  #assertDraft(): void {
    if (this.#state.status !== PolicyStatuses.DRAFT) {
      throw PoliciesErrors.notADraft();
    }
  }
}
