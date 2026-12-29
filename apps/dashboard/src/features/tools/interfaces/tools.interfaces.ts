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

export interface IToolSummary {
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

export interface IToolDetail extends IToolSummary {
  /** Read together with `currentFingerprintId`, so the two always belong together. */
  readonly currentDefinition: ToolDefinition;
}

export interface IToolsPageData {
  readonly items: readonly IToolSummary[];
  readonly meta: PageMeta;
}

export interface IToolsFilter {
  /** Null means every status. */
  readonly status: ToolStatus | null;
  /** Null means every upstream. */
  readonly upstreamId: string | null;
}

/** One definition that the server has served. */
export interface IToolVersion {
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

export interface IToolVersionsPageData {
  readonly items: readonly IToolVersion[];
  readonly meta: PageMeta;
}

export interface IToolReview {
  /** Null when it is not among the newest 200 versions. */
  readonly current: IToolVersion | null;
  readonly approved: IToolVersion | null;
  /** The newest rejected version before the current one, among the versions that were read. */
  readonly lastRejected: IToolVersion | null;
}

/** Only the fields to change; `version` is the tool's version as last read. */
export interface IUpdateToolInput extends Partial<ToolLabels> {
  readonly version: number;
  readonly status?: "active" | "disabled";
}
