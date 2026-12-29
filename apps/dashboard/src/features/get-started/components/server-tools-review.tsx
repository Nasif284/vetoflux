import { type Ref, useState } from "react";
import { Button } from "../../../shared/ui/button.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import { ErrorBanner } from "../../agents/index.ts";
import { useTools } from "../../tools/index.ts";
import type { IUpstreamSummary, useSyncTools } from "../../upstreams/index.ts";
import { SetupSteps } from "../constants/setup-steps.ts";
import { mapToolsLoadError, REVIEW_COPY } from "../messages/get-started.messages.ts";
import { HeldToolsBanner } from "./held-tools-banner.tsx";
import { ReviewToolsTable } from "./review-tools-table.tsx";
import { ServerSyncNotice } from "./server-sync-notice.tsx";
import { SetupStepCard } from "./setup-step-card.tsx";
import { StepActions } from "./step-actions.tsx";

export interface IServerToolsReviewProps {
  readonly workspaceId: string;
  readonly server: IUpstreamSummary;
  readonly sync: ReturnType<typeof useSyncTools>;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onOpenTool: (toolId: string) => void;
  readonly onOpenUpstream: (upstreamId: string) => void;
  readonly onContinue: () => void;
}

export function ServerToolsReview({
  workspaceId,
  server,
  sync,
  headingRef,
  onOpenTool,
  onOpenUpstream,
  onContinue,
}: IServerToolsReviewProps) {
  const [page, setPage] = useState(1);
  const toolsQuery = useTools(workspaceId, { status: null, upstreamId: server.id }, page);
  const hasNoTools = toolsQuery.data?.meta.totalItems === 0;
  const isUnsynced = hasNoTools && (server.lastSyncedAt === null || sync.isError);

  function description(): string {
    if (isUnsynced && !sync.isPending) {
      return `${server.name} is saved. Vetoflux could not read its tools yet, so there is nothing to review.`;
    }
    return hasNoTools ? REVIEW_COPY.empty : REVIEW_COPY.held;
  }

  return (
    <SetupStepCard
      step={SetupSteps.REVIEW_TOOLS}
      description={description()}
      headingRef={headingRef}
    >
      {hasNoTools ? (
        <ServerSyncNotice
          server={server}
          sync={sync}
          isUnsynced={isUnsynced}
          onOpenUpstream={onOpenUpstream}
        />
      ) : (
        <>
          <HeldToolsBanner workspaceId={workspaceId} />
          {toolsQuery.isError ? (
            <ErrorBanner
              error={mapToolsLoadError(toolsQuery.error)}
              onRetry={() => {
                void toolsQuery.refetch();
              }}
            />
          ) : (
            <ReviewToolsTable
              toolsPage={toolsQuery.data}
              onOpenTool={onOpenTool}
              onPageChange={setPage}
            />
          )}
          <StepActions>
            <Button icon={<IconChevronRight size={16} />} onClick={onContinue}>
              Continue
            </Button>
          </StepActions>
        </>
      )}
    </SetupStepCard>
  );
}
