import type { IToolReview, IToolSummary, IToolVersion } from "../interfaces/tools.interfaces.ts";

/** What there is to decide about the version that the server serves. */
export type ReviewState =
  /** Not loaded, or the current version was not found: nothing may be decided. */
  | { readonly kind: "unknown" }
  | { readonly kind: "approved"; readonly current: IToolVersion }
  | { readonly kind: "first"; readonly current: IToolVersion }
  | { readonly kind: "changed"; readonly current: IToolVersion; readonly approved: IToolVersion }
  /** Another version is approved, but it is too old to be found and compared. */
  | { readonly kind: "approved-not-shown"; readonly current: IToolVersion }
  | { readonly kind: "went-back"; readonly current: IToolVersion; readonly approved: IToolVersion }
  | { readonly kind: "approvals-cleared"; readonly current: IToolVersion }
  | {
      readonly kind: "rejected";
      readonly current: IToolVersion;
      readonly approved: IToolVersion | null;
    };

export function reviewState(tool: IToolSummary, review: IToolReview | undefined): ReviewState {
  const current = review?.current ?? null;
  const approved = review?.approved ?? null;
  if (current === null) {
    return { kind: "unknown" };
  }
  if (tool.approvedFingerprintId === current.id) {
    return { kind: "approved", current };
  }
  if (current.status === "rejected") {
    return { kind: "rejected", current, approved };
  }
  const isPending = current.status === "pending_review";
  if (tool.approvedFingerprintId === null) {
    return { kind: isPending ? "first" : "approvals-cleared", current };
  }
  if (approved === null) {
    return { kind: "approved-not-shown", current };
  }
  return { kind: isPending ? "changed" : "went-back", current, approved };
}

/** Null where a button is not shown at all. */
export interface IDecisionLabels {
  readonly approve: string | null;
  readonly reject: string | null;
}

export function versionLabel(version: IToolVersion): string {
  return `v${String(version.number)}`;
}

export function decisionLabels(state: ReviewState): IDecisionLabels {
  if (state.kind === "unknown" || state.kind === "approved" || state.kind === "rejected") {
    return { approve: null, reject: null };
  }
  if (state.kind === "approvals-cleared") {
    return { approve: "Approve again", reject: null };
  }
  const version = versionLabel(state.current);
  if (state.current.status === "approved") {
    return { approve: `Approve ${version} again`, reject: null };
  }
  return state.kind === "first" && state.current.number === 1
    ? { approve: "Approve", reject: "Reject" }
    : { approve: `Approve ${version}`, reject: `Reject ${version}` };
}

/** The approved version to compare with, when there is one. */
export function comparedVersion(state: ReviewState): IToolVersion | null {
  return state.kind === "changed" || state.kind === "went-back" || state.kind === "rejected"
    ? state.approved
    : null;
}
