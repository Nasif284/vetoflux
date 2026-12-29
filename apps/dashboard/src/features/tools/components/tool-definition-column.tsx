import { useState } from "react";
import type { IOpenParts } from "../hooks/use-open-parts.ts";
import type { IToolDetail } from "../interfaces/tools.interfaces.ts";
import type { IDefinitionChanges } from "../lib/definition-changes.ts";
import { type IDefinitionPart, metaPart } from "../lib/definition-parts.ts";
import { comparedVersion, type ReviewState, versionLabel } from "../lib/review-state.ts";
import { comparisonCopy } from "../messages/review.messages.ts";
import { ChangesCard } from "./changes-card.tsx";
import { DefinitionCard } from "./definition-card.tsx";
import { OutsideApprovalCard } from "./outside-approval-card.tsx";
import { ScanCard } from "./scan-card.tsx";

export interface IToolDefinitionColumnProps {
  readonly tool: IToolDetail;
  readonly state: ReviewState;
  readonly isReplaced: boolean;
  readonly parts: readonly IDefinitionPart[];
  /** Null when there is no approved version to compare with. */
  readonly changes: IDefinitionChanges | null;
  readonly openParts: IOpenParts;
}

export function ToolDefinitionColumn({
  tool,
  state,
  isReplaced,
  parts,
  changes,
  openParts,
}: IToolDefinitionColumnProps) {
  const [showsFull, setShowsFull] = useState(false);
  const approved = comparedVersion(state);
  const meta = metaPart(tool.currentDefinition);
  const isComparison = state.kind !== "unknown" && approved !== null && changes !== null;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-24">
      {isComparison ? (
        <ChangesCard
          key={state.current.id}
          description={comparisonCopy(state, isReplaced)}
          approved={approved}
          current={state.current}
          isReplaced={isReplaced}
          changes={changes}
          currentParts={parts}
          openParts={openParts}
          {...(showsFull
            ? {}
            : {
                onShowFull: () => {
                  setShowsFull(true);
                },
              })}
        />
      ) : null}
      {!isComparison || (showsFull && changes.hasUnseenChange) ? (
        <DefinitionCard
          title={
            state.kind === "unknown" ? "Definition" : `Definition · ${versionLabel(state.current)}`
          }
          parts={parts}
          openParts={openParts}
        />
      ) : null}
      {meta !== null ? <OutsideApprovalCard part={meta} openParts={openParts} /> : null}
      <ScanCard hasFindings={state.kind !== "unknown" && state.current.hasScanFindings} />
    </div>
  );
}
