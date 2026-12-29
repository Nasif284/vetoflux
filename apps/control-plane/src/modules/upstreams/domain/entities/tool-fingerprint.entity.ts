import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import {
  ToolFingerprintStatuses,
  type ToolFingerprintStatus,
} from "../enums/tool-fingerprint-status.enum.ts";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";
import type { FingerprintHashes } from "../value-objects/fingerprint-hashes.value-object.ts";
import type { ToolDefinition } from "../value-objects/tool-definition.value-object.ts";
import type { ToolFingerprintId } from "../value-objects/tool-fingerprint-id.value-object.ts";
import type { ToolId } from "../value-objects/tool-id.value-object.ts";

interface IToolFingerprintState {
  id: ToolFingerprintId;
  toolId: ToolId;
  hashes: FingerprintHashes;
  definition: ToolDefinition;
  status: ToolFingerprintStatus;
  reviewedBy: UserId | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

export interface IRecordToolFingerprintInput {
  id: ToolFingerprintId;
  toolId: ToolId;
  hashes: FingerprintHashes;
  definition: ToolDefinition;
  now: Date;
}

export type RestoreToolFingerprintInput = IToolFingerprintState;

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

/** One distinct definition an upstream has served for a tool, and its review. */
export class ToolFingerprint {
  readonly #state: IToolFingerprintState;

  private constructor(state: IToolFingerprintState) {
    this.#state = state;
  }

  static record(input: IRecordToolFingerprintInput): ToolFingerprint {
    return new ToolFingerprint({
      id: input.id,
      toolId: input.toolId,
      hashes: input.hashes,
      definition: input.definition,
      status: ToolFingerprintStatuses.PENDING_REVIEW,
      reviewedBy: null,
      reviewedAt: null,
      createdAt: copyDate(input.now),
    });
  }

  static restore(input: RestoreToolFingerprintInput): ToolFingerprint {
    return new ToolFingerprint({
      ...input,
      reviewedAt: copyDate(input.reviewedAt),
      createdAt: copyDate(input.createdAt),
    });
  }

  get id(): ToolFingerprintId {
    return this.#state.id;
  }

  get toolId(): ToolId {
    return this.#state.toolId;
  }

  get hashes(): FingerprintHashes {
    return this.#state.hashes;
  }

  get definition(): ToolDefinition {
    return this.#state.definition;
  }

  get status(): ToolFingerprintStatus {
    return this.#state.status;
  }

  get reviewedBy(): UserId | null {
    return this.#state.reviewedBy;
  }

  get reviewedAt(): Date | null {
    return copyDate(this.#state.reviewedAt);
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  approve(by: UserId, now: Date): void {
    this.#review(ToolFingerprintStatuses.APPROVED, by, now);
  }

  reject(by: UserId, now: Date): void {
    this.#review(ToolFingerprintStatuses.REJECTED, by, now);
  }

  #review(outcome: ToolFingerprintStatus, by: UserId, now: Date): void {
    // Security: a review is final, so nobody can overwrite another person's decision.
    if (this.#state.status !== ToolFingerprintStatuses.PENDING_REVIEW) {
      throw UpstreamsErrors.fingerprintAlreadyReviewed();
    }
    this.#state.status = outcome;
    this.#state.reviewedBy = by;
    this.#state.reviewedAt = copyDate(now);
  }
}
