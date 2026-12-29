import { ConfigPublicationReasons } from "../../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { ToolChangeTypes } from "../../../domain/enums/tool-change-type.enum.ts";
import type { IClock } from "../../ports/services/clock.port.ts";
import type { IToolsTransaction } from "../../ports/services/tools-transaction.port.ts";
import type {
  IApproveToolFingerprint,
  IApproveToolFingerprintInput,
  ApproveToolFingerprintResult,
} from "../../ports/use-cases/tools/approve-tool-fingerprint.use-case.port.ts";
import { checkedToolFingerprintId, checkedToolId } from "./checked-tool-ids.ts";
import { loadToolReview, recordToolReview } from "./tool-review.ts";
import { toToolSummary } from "../../mappers/tool-summary.mapper.ts";

export class ApproveToolFingerprintUseCase implements IApproveToolFingerprint {
  readonly #transaction: IToolsTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IToolsTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: IApproveToolFingerprintInput): Promise<ApproveToolFingerprintResult> {
    const toolId = checkedToolId(input.toolId);
    const fingerprintId = checkedToolFingerprintId(input.fingerprintId);
    const { workspaceId, userId } = input;
    const now = this.#clock.now();

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const ids = { workspaceId, toolId, fingerprintId };
      const review = await loadToolReview(repositories, ids);
      const { tool, fingerprint } = review;
      // The first review stays as it was; the event names the person who approves it again.
      if (!tool.isBackTo(fingerprint)) {
        fingerprint.approve(userId, now);
        await repositories.fingerprints.markReviewed(workspaceId, fingerprint);
      }
      tool.approve(fingerprintId, now);
      await repositories.tools.update(workspaceId, [tool]);
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.TOOL_APPROVED,
      );
      await recordToolReview(repositories, review, {
        workspaceId,
        userId,
        ip: input.ip,
        changeType: ToolChangeTypes.APPROVED,
        now,
        configVersion,
      });
      return toToolSummary(tool);
    });
  }
}
