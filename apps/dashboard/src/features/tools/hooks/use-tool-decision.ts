import { useMemo } from "react";
import type { IToolDetail, IToolReview } from "../interfaces/tools.interfaces.ts";
import { approvalBlock, requiredParts } from "../lib/approval-block.ts";
import { compareVersions } from "../lib/definition-changes.ts";
import { definitionParts, isSameDefinition } from "../lib/definition-parts.ts";
import { comparedVersion, reviewState } from "../lib/review-state.ts";
import { useOpenParts } from "./use-open-parts.ts";

/** What to show of the definition on screen, and whether it may be approved. */
export function useToolDecision(
  tool: IToolDetail,
  review: IToolReview | undefined,
  isReplaced: boolean,
) {
  const { currentDefinition } = tool;
  const state = useMemo(() => reviewState(tool, review), [tool, review]);
  const parts = useMemo(() => definitionParts(currentDefinition), [currentDefinition]);
  const approved = comparedVersion(state);
  const current = state.kind === "unknown" ? null : state.current;
  const changes = useMemo(
    () =>
      approved === null || current === null
        ? null
        : compareVersions(approved, { ...current, definition: currentDefinition }),
    [approved, current, currentDefinition],
  );
  const isVersionShown = useMemo(
    () => current !== null && isSameDefinition(current.definition, currentDefinition),
    [current, currentDefinition],
  );
  const openParts = useOpenParts(`${approved?.id ?? "full"}|${tool.currentFingerprintId}`);
  const approveBlock =
    current === null
      ? "The review status is not known."
      : approvalBlock({
          current,
          isReplaced,
          isVersionShown,
          changes,
          required: requiredParts(parts, changes),
          isOpen: openParts.isOpen,
        });

  return { state, parts, changes, openParts, approveBlock };
}
