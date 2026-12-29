import { formatDate, formatTime, isToday } from "../../../shared/lib/format-date.ts";
import { MAX_REVIEW_VERSIONS } from "../constants/review-limits.ts";
import { ToolStatuses } from "../constants/tool-statuses.ts";
import type { IToolSummary, IToolVersion } from "../interfaces/tools.interfaces.ts";
import { toVisibleString } from "../lib/visible-text.ts";
import { comparedVersion, type ReviewState, versionLabel } from "../lib/review-state.ts";

export interface IReasonCopy {
  readonly title: string;
  readonly message: string;
}

const WHY_HELD = "Why it is held";

export function reviewerName(
  userId: string,
  memberNames: ReadonlyMap<string, string> | undefined,
): string {
  // Security: an id is never shown, so a missing name becomes a neutral word.
  return memberNames === undefined
    ? "a workspace member"
    : toVisibleString(memberNames.get(userId) ?? "a former member");
}

function reviewTime(iso: string | null): string {
  if (iso === null) {
    return "";
  }
  const time = formatTime(new Date(iso));
  return isToday(iso) ? ` at ${time}` : ` on ${formatDate(iso)} at ${time}`;
}

function rejectedCopy(
  { current, approved }: Extract<ReviewState, { kind: "rejected" }>,
  memberNames: ReadonlyMap<string, string> | undefined,
): IReasonCopy {
  const by =
    current.reviewedBy === null ? "" : ` by ${reviewerName(current.reviewedBy, memberNames)}`;
  const isFinal = "A review is final, so this version can’t be approved.";
  return {
    title: `Rejected${by}${reviewTime(current.reviewedAt)}`,
    message:
      approved === null
        ? isFinal
        : `${isFinal} The tool works again by itself if the server goes back to ${versionLabel(approved)}.`,
  };
}

function disabledCopy(state: ReviewState): IReasonCopy | null {
  const title = "Turned off for every agent";
  switch (state.kind) {
    case "changed":
      return {
        title,
        message:
          "Its definition also changed since it was approved. Approving keeps it turned off.",
      };
    case "first":
      return {
        title,
        message: "Nobody has reviewed its definition yet. Approving keeps it turned off.",
      };
    case "rejected":
      return {
        title,
        message: `${versionLabel(state.current)} was rejected. A review is final, so this version can’t be approved.`,
      };
    case "went-back":
    case "approvals-cleared":
    case "approved-not-shown":
      return {
        title,
        message: "Its definition also needs a new approval. Approving keeps it turned off.",
      };
    case "approved":
      return { title, message: "No agent can call it until someone turns it on again." };
    case "unknown":
      return null;
  }
}

/** Names a version that was refused after the approved one; empty when there is none. */
function earlierRejection(state: ReviewState, lastRejected: IToolVersion | null): string {
  const approvedNumber = comparedVersion(state)?.number ?? 0;
  return lastRejected !== null && lastRejected.number > approvedNumber
    ? ` ${versionLabel(lastRejected)} was rejected.`
    : "";
}

/** The box under the title: why no agent can call the tool. Null when there is nothing to say. */
export function reasonCopy(
  tool: IToolSummary,
  state: ReviewState,
  lastRejected: IToolVersion | null,
  memberNames: ReadonlyMap<string, string> | undefined,
): IReasonCopy | null {
  if (tool.status === ToolStatuses.DISABLED) {
    const copy = disabledCopy(state);
    if (copy !== null) {
      return copy;
    }
  }
  switch (state.kind) {
    case "first":
      return {
        title: WHY_HELD,
        message:
          state.current.number === 1
            ? "This tool is new, so nobody has reviewed it yet. No agent can call it until someone approves it."
            : `No definition of this tool is approved now.${earlierRejection(state, lastRejected)} No agent can call it until someone approves ${versionLabel(state.current)}.`,
      };
    case "changed":
      return {
        title: WHY_HELD,
        message: `Its definition changed since it was approved.${earlierRejection(state, lastRejected)} No agent can call it until someone approves ${versionLabel(state.current)}.`,
      };
    case "went-back": {
      const version = versionLabel(state.current);
      return {
        title: WHY_HELD,
        message: `The server went back to ${version}, which was approved before. No agent can call it until someone approves ${version} again.`,
      };
    }
    case "approvals-cleared":
      return {
        title: WHY_HELD,
        message:
          "The upstream’s URL changed, so its approvals were cleared. No agent can call it until someone approves it again.",
      };
    case "approved-not-shown":
      return {
        title: "The approved definition can’t be shown",
        message: `This tool has more than ${String(MAX_REVIEW_VERSIONS)} versions, and the approved one is not among the newest. Read the whole definition below.`,
      };
    case "rejected":
      return rejectedCopy(state, memberNames);
    case "approved":
    case "unknown":
      return null;
  }
}

/** The line at the end of the page: what the buttons do, and what agents get meanwhile. */
export function footerNote(tool: IToolSummary, state: ReviewState): string | null {
  if (state.kind === "unknown") {
    return null;
  }
  const version = versionLabel(state.current);
  if (tool.status === ToolStatuses.DISABLED) {
    const base = "Agents don’t see this tool, and calls get -32008 VF_TOOL_DISABLED.";
    return state.kind === "approved" ? base : `${base} Turning it on does not approve ${version}.`;
  }
  switch (state.kind) {
    case "changed":
      return `Approve lets agents call the tool with ${version}. Reject is final and keeps it held. Agents calling it meanwhile get -32005 VF_TOOL_HELD.`;
    case "went-back":
      return `Approve lets agents call the tool with ${version}. Agents calling it meanwhile get -32005 VF_TOOL_HELD.`;
    case "rejected":
      return `Agents calling ${tool.name} get -32005 VF_TOOL_HELD while it is held. To stop it for good, turn it off for every agent.`;
    default:
      return null;
  }
}

export function comparisonCopy(state: ReviewState, isReplaced: boolean): string {
  const approved = comparedVersion(state);
  if (state.kind === "unknown" || approved === null) {
    return "";
  }
  const current = versionLabel(state.current);
  const right = isReplaced
    ? current
    : state.kind === "went-back"
      ? `the current ${current}`
      : `the new ${current}`;
  return `Approved ${versionLabel(approved)} on the left, ${right} on the right`;
}

/** The heading of the right column of a comparison. */
export function currentVersionHeading(version: IToolVersion, isReplaced: boolean): string {
  return [
    versionLabel(version),
    [
      ...(isReplaced ? [] : ["current"]),
      ...(version.status === "pending_review" ? ["pending review"] : []),
      ...(version.status === "rejected" ? ["rejected"] : []),
    ].join(", "),
  ]
    .filter((text) => text !== "")
    .join(" · ");
}
