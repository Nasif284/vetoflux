import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { useMemberNames } from "../../members/index.ts";
import { MAX_REVIEW_VERSIONS } from "../constants/review-limits.ts";
import { ToolStatuses } from "../constants/tool-statuses.ts";
import { useApproveDefinition } from "../hooks/use-approve-definition.ts";
import { usePinnedTool } from "../hooks/use-pinned-tool.ts";
import { useToolDecision } from "../hooks/use-tool-decision.ts";
import { useToolReview } from "../hooks/use-tool-review.ts";
import { useUpdateTool } from "../hooks/use-update-tool.ts";
import type { IToolDetail } from "../interfaces/tools.interfaces.ts";
import { decisionLabels, versionLabel } from "../lib/review-state.ts";
import { footerNote, reasonCopy } from "../messages/review.messages.ts";
import {
  isNotServedAnymore,
  mapToolWriteError,
  NOT_SERVED_COPY,
  STILL_HELD_COPY,
} from "../messages/tools.messages.ts";
import { DefinitionHistoryCard } from "./definition-history-card.tsx";
import { ErrorBanner } from "./error-banner.tsx";
import { Note } from "./note.tsx";
import { ReasonBlock } from "./reason-block.tsx";
import { RejectDefinitionDialog } from "./reject-definition-dialog.tsx";
import { ToolDefinitionColumn } from "./tool-definition-column.tsx";
import { ToolHeader } from "./tool-header.tsx";
import { ToolLabelsCard } from "./tool-labels-card.tsx";
import { ToolLoading } from "./tool-loading.tsx";
import { TurnOffToolDialog } from "./turn-off-tool-dialog.tsx";

export interface IToolDetailViewProps {
  readonly workspaceId: string;
  /** The newest answer; the text on screen may stay an older one. */
  readonly tool: IToolDetail;
  readonly upstreamName: string;
  readonly canManage: boolean;
}

const VIEWER_NOTE = "Only owners and admins can review a tool, change its labels or turn it off.";

export function ToolDetailView({
  workspaceId,
  tool,
  upstreamName,
  canManage,
}: IToolDetailViewProps) {
  const { shown, isReplaced, showLatest, readLatestId } = usePinnedTool(workspaceId, tool);
  const reviewQuery = useToolReview(workspaceId, shown);
  // Security: after a failed reload the old status is not trusted, so nothing can be decided.
  const review = reviewQuery.isError ? undefined : reviewQuery.data;
  const { state, parts, changes, openParts, approveBlock } = useToolDecision(
    shown,
    review,
    isReplaced,
  );
  const membersQuery = useMemberNames(workspaceId);
  const approveDefinition = useApproveDefinition(workspaceId, tool.id);
  const turnOn = useUpdateTool(workspaceId, tool.id);
  const [notice, setNotice] = useState<IDisplayError | null>(null);
  const [isTurningOff, setIsTurningOff] = useState(false);
  // An id and not a flag: a dialog never stays open for a definition that came later.
  const [rejectingId, setRejectingId] = useState<string | null>(null);

  const reason = reasonCopy(tool, state, review?.lastRejected ?? null, membersQuery.data);
  const note = canManage ? footerNote(tool, state) : VIEWER_NOTE;
  const awaitsNewReview =
    isReplaced ||
    (state.kind === "unknown"
      ? tool.status !== ToolStatuses.ACTIVE
      : state.kind !== "approved" && state.current.number > 1);
  const isUnknown = !reviewQuery.isPending && state.kind === "unknown";

  function showOutdated(error: unknown): void {
    setRejectingId(null);
    // An old version approved before is "already reviewed", also when the server moved on.
    if (isNotServedAnymore(error) || readLatestId() !== shown.currentFingerprintId) {
      setNotice(NOT_SERVED_COPY);
      return;
    }
    setNotice(mapToolWriteError(error));
  }

  function loadNewDefinition(): void {
    setNotice(null);
    showLatest();
  }

  function approve(): void {
    setNotice(null);
    approveDefinition.mutate(shown.currentFingerprintId, { onError: showOutdated });
  }

  function turnOnTool(): void {
    setNotice(null);
    turnOn.mutate(
      { version: tool.version, status: ToolStatuses.ACTIVE },
      {
        onSuccess: ({ status }) => {
          setNotice(status === ToolStatuses.HELD ? STILL_HELD_COPY : null);
        },
        onError: (error) => {
          setNotice(mapToolWriteError(error));
        },
      },
    );
  }

  return (
    <>
      <ToolHeader
        tool={tool}
        upstreamName={upstreamName}
        canManage={canManage}
        decisions={decisionLabels(state)}
        approveBlock={approveBlock}
        canReject={!isReplaced}
        isApproving={approveDefinition.isPending}
        isTurningOn={turnOn.isPending}
        onApprove={approve}
        onReject={() => {
          setNotice(null);
          setRejectingId(shown.currentFingerprintId);
        }}
        onTurnOff={() => {
          setNotice(null);
          setIsTurningOff(true);
        }}
        onTurnOn={turnOnTool}
      />
      <ErrorBanner error={notice} />
      {isReplaced ? (
        <Banner
          tone="blocked"
          title="The server changed this tool while you were reading"
          message={`The text below is the older ${state.kind === "unknown" ? "version" : versionLabel(state.current)}. Load the new definition to review it.`}
          action={
            <Button variant="ghost" size="sm" onClick={loadNewDefinition}>
              Load the new definition
            </Button>
          }
        />
      ) : null}
      {isUnknown ? (
        <ErrorBanner
          error={{
            tone: "blocked",
            title: "Could not load the review status",
            message: reviewQuery.isError
              ? "You can’t approve or reject until it loads."
              : `The current version is not among the newest ${String(MAX_REVIEW_VERSIONS)}, so you can’t approve or reject it here.`,
          }}
          retryLabel="Try again"
          onRetry={() => {
            void reviewQuery.refetch();
          }}
        />
      ) : null}
      {reason !== null && !isReplaced ? <ReasonBlock reason={reason} /> : null}
      <div className="flex w-full items-start gap-24">
        {reviewQuery.isPending ? (
          <ToolLoading label="Loading the review status" />
        ) : (
          <ToolDefinitionColumn
            key={shown.currentFingerprintId}
            tool={shown}
            state={state}
            isReplaced={isReplaced}
            parts={parts}
            changes={changes}
            openParts={openParts}
          />
        )}
        <div className="flex w-[380px] shrink-0 flex-col gap-24">
          <ToolLabelsCard
            workspaceId={workspaceId}
            tool={tool}
            shownId={shown.currentFingerprintId}
            canManage={canManage}
            awaitsNewReview={awaitsNewReview}
            onNotice={setNotice}
          />
          {isUnknown ? null : (
            <DefinitionHistoryCard
              workspaceId={workspaceId}
              toolId={tool.id}
              memberNames={membersQuery.data}
            />
          )}
        </div>
      </div>
      {note !== null && !isReplaced ? <Note text={note} /> : null}
      {isTurningOff ? (
        <TurnOffToolDialog
          workspaceId={workspaceId}
          tool={tool}
          upstreamName={upstreamName}
          onClose={() => {
            setIsTurningOff(false);
          }}
        />
      ) : null}
      {state.kind !== "unknown" && !isReplaced && rejectingId === state.current.id ? (
        <RejectDefinitionDialog
          workspaceId={workspaceId}
          tool={tool}
          upstreamName={upstreamName}
          version={state.current}
          onClose={() => {
            setRejectingId(null);
          }}
          onOutdated={showOutdated}
        />
      ) : null}
    </>
  );
}
