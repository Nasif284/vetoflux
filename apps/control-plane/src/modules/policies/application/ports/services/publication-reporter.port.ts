import type { ErrorCode } from "@vetoflux/errors";

/** Counts and codes only, never a rule's text or the change note. */
export interface IPublicationReport {
  requestId: string;
  workspaceId: string;
  /** Null when the publish ended before the draft was read. */
  versionNo: number | null;
  /** Enabled rules; null when the publish ended before they were read. */
  ruleCount: number | null;
  durationMs: number;
  /** Null when the draft was published. */
  errorCode: ErrorCode | null;
}

export interface IPublicationReporter {
  /** Called once for every publish, however it ended. */
  report(report: IPublicationReport): void;
}
