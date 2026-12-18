import type { RetentionPolicy } from "../../domain/services/retention-policy.ts";
import type { RetentionRepository } from "../ports/repositories/retention.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type {
  PurgeExpiredRows,
  PurgeExpiredRowsInput,
  PurgeExpiredRowsResult,
} from "../ports/use-cases/purge-expired-rows.use-case.port.ts";
import { RetentionErrors } from "../../domain/errors/retention.errors.ts";

export class PurgeExpiredRowsUseCase implements PurgeExpiredRows {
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
      throw RetentionErrors.batchSizeInvalid();
    }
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
      rateLimitCounters: await deleteAll(batchSize, (limit) =>
        retention.deleteRateLimitWindowsStartedBefore(cutoffs.rateLimitWindowsStartedBefore, limit),
      ),
    };
  }
}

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
