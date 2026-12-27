import type { components } from "../../../shared/api-client/schema.gen.ts";

export type ToolResponse = components["schemas"]["ToolResponse"];
export type ToolDetailResponse = components["schemas"]["ToolDetailResponse"];
export type ToolResponsePage = components["schemas"]["ToolResponsePage"];
export type ToolFingerprintResponse = components["schemas"]["ToolFingerprintResponse"];
export type ToolFingerprintResponsePage = components["schemas"]["ToolFingerprintResponsePage"];
export type UpdateToolRequest = components["schemas"]["UpdateToolRequest"];
export type PageMeta = components["schemas"]["PageMeta"];

export type ToolStatus = ToolResponse["status"];
export type HeldReason = NonNullable<ToolResponse["heldReason"]>;
export type LabelSource = ToolResponse["labelSource"];
export type FingerprintStatus = ToolFingerprintResponse["status"];
export type ToolLabels = Readonly<ToolResponse["labels"]>;

/** Untrusted JSON as the server sent it: show its text only through `UntrustedText`. */
export type ToolDefinition = Readonly<Record<string, unknown>>;

export interface ToolSummary {
  readonly id: string;
  readonly name: string;
  readonly upstreamId: string;
  readonly status: ToolStatus;
  readonly heldReason: HeldReason | null;
  readonly labels: ToolLabels;
  readonly labelSource: LabelSource;
  readonly currentFingerprintId: string;
  readonly approvedFingerprintId: string | null;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly version: number;
}

export interface ToolDetail extends ToolSummary {
  /** Read together with `currentFingerprintId`, so the two always belong together. */
  readonly currentDefinition: ToolDefinition;
}

export interface ToolsPageData {
  readonly items: readonly ToolSummary[];
  readonly meta: PageMeta;
}

export interface ToolsFilter {
  /** Null means every status. */
  readonly status: ToolStatus | null;
  /** Null means every upstream. */
  readonly upstreamId: string | null;
}

/** One definition that the server has served. */
export interface ToolVersion {
  readonly id: string;
  /** 1 is the oldest. The API has no numbers: this one is worked out from the list. */
  readonly number: number;
  readonly definition: ToolDefinition;
  readonly descriptionHash: string;
  readonly schemaHash: string;
  readonly status: FingerprintStatus;
  readonly reviewedBy: string | null;
  readonly reviewedAt: string | null;
  readonly createdAt: string;
  readonly isCurrent: boolean;
  /** True when the API sends a list, even an empty one: this page can't show findings yet. */
  readonly hasScanFindings: boolean;
}

export interface ToolVersionsPageData {
  readonly items: readonly ToolVersion[];
  readonly meta: PageMeta;
}

export interface ToolReview {
  /** Null when it is not among the newest 200 versions. */
  readonly current: ToolVersion | null;
  readonly approved: ToolVersion | null;
  /** The newest rejected version before the current one, among the versions that were read. */
  readonly lastRejected: ToolVersion | null;
}

/** Only the fields to change; `version` is the tool's version as last read. */
export interface UpdateToolInput extends Partial<ToolLabels> {
  readonly version: number;
  readonly status?: "active" | "disabled";
}
