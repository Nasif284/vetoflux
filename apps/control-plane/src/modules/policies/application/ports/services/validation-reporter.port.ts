import type { ErrorCode } from "@vetoflux/errors";
import type { PolicyAnswerProblem } from "../../../domain/enums/policy-answer-problem.enum.ts";

/** Counts and codes only, never a rule's text or the policy engine's words. */
export interface IValidationReport {
  requestId: string;
  workspaceId: string;
  /** Null when the validation ended before the draft was read. */
  versionNo: number | null;
  /** Enabled rules; null when the validation ended before the draft was read. */
  ruleCount: number | null;
  /** What the client is told: errors of a refused draft, warnings of a valid one. */
  problemCount: number;
  durationMs: number;
  /** Null when the draft is valid. */
  errorCode: ErrorCode | null;
  /** Set when the policy engine gave an answer that cannot be trusted. */
  answerProblem: PolicyAnswerProblem | null;
}

export interface IValidationReporter {
  /** Called once for every validation, however it ended. */
  report(report: IValidationReport): void;
}
