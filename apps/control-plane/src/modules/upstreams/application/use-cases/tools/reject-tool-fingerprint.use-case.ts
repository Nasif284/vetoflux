import { ToolChangeTypes } from "../../../domain/enums/tool-change-type.enum.ts";
import type { IClock } from "../../ports/services/clock.port.ts";
import type { IToolsTransaction } from "../../ports/services/tools-transaction.port.ts";
import type {
  IRejectToolFingerprint,
  IRejectToolFingerprintInput,
  RejectToolFingerprintResult,
} from "../../ports/use-cases/tools/reject-tool-fingerprint.use-case.port.ts";
import { checkedToolFingerprintId, checkedToolId } from "./checked-tool-ids.ts";
import { loadToolReview, recordToolReview } from "./tool-review.ts";
import { toToolSummary } from "../../mappers/tool-summary.mapper.ts";

// A rejection changes nothing in the bundle, so it publishes no new config version.
const NO_CONFIG_VERSION = 0n;

export class RejectToolFingerprintUseCase implements IRejectToolFingerprint {
  readonly #transaction: IToolsTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IToolsTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: IRejectToolFingerprintInput): Promise<RejectToolFingerprintResult> {
    const toolId = checkedToolId(input.toolId);
    const fingerprintId = checkedToolFingerprintId(input.fingerprintId);
    const { workspaceId, userId } = input;
    const now = this.#clock.now();

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const ids = { workspaceId, toolId, fingerprintId };
      const review = await loadToolReview(repositories, ids);
      review.fingerprint.reject(userId, now);
      await repositories.fingerprints.markReviewed(workspaceId, review.fingerprint);
      await recordToolReview(repositories, review, {
        workspaceId,
        userId,
        ip: input.ip,
        changeType: ToolChangeTypes.REJECTED,
        now,
        configVersion: NO_CONFIG_VERSION,
      });
      return toToolSummary(review.tool);
    });
  }
}
