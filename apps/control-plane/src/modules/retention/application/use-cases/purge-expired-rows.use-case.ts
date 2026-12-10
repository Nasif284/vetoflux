import { DomainError } from "@vetoflux/errors";
import type { RetentionPolicy } from "../../domain/services/retention-policy.ts";
import type { RetentionRepository } from "../ports/repositories/retention.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";

export interface PurgeExpiredRowsInput {
  /** The most rows one delete statement removes; at least 1. */
  batchSize: number;
}

/** How many rows were deleted from each table. */
export interface PurgeExpiredRowsResult {
  signupRequests: number;
  invites: number;
  emails: number;
  idempotencyKeys: number;
}

export class PurgeExpiredRows {
  readonly #retention: RetentionRepository;
  readonly #policy: RetentionPolicy;
  readonly #clock: Clock;

  constructor(deps: { retention: RetentionRepository; policy: RetentionPolicy; clock: Clock }) {
    this.#retention = deps.retention;
    this.#policy = deps.policy;
    this.#clock = deps.clock;
  }

  async execute(input: PurgeExpiredRowsInput): Promise<PurgeExpiredRowsResult> {
    const { batchSize } = input;
    if (!Number.isInteger(batchSize) || batchSize < 1) {
      throw new DomainError(
        "VF_VALIDATION_FAILED",
        "Batch size must be a whole number of at least 1.",
      );
    }
    // One "now" for the whole run, so every table is cut at the same moment.
    const cutoffs = this.#policy.cutoffs(this.#clock.now());
    const retention = this.#retention;
    return {
      signupRequests: await deleteAll(batchSize, (limit) =>
        retention.deleteSignupRequestsCreatedBefore(cutoffs.signupRequestsCreatedBefore, limit),
      ),
      invites: await deleteAll(batchSize, (limit) =>
        retention.deleteInvitesFinishedBefore(cutoffs.invitesFinishedBefore, limit),
      ),
      emails: await deleteAll(batchSize, (limit) =>
        retention.deleteEmailsFinishedBefore(cutoffs.emailsFinishedBefore, limit),
      ),
      idempotencyKeys: await deleteAll(batchSize, (limit) =>
        retention.deleteIdempotencyKeysExpiredBefore(cutoffs.idempotencyKeysExpiredBefore, limit),
      ),
    };
  }
}

// Small batches keep each delete's locks short; a batch smaller than the limit was the last one.
async function deleteAll(
  batchSize: number,
  deleteBatch: (limit: number) => Promise<number>,
): Promise<number> {
  let total = 0;
  for (;;) {
    const deleted = await deleteBatch(batchSize);
    total += deleted;
    if (deleted < batchSize) {
      return total;
    }
  }
}
