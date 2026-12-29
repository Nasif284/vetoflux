import type { Ref } from "react";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import type { IUpstreamSummary, useSyncTools } from "../../upstreams/index.ts";
import { type SetupStep, SetupSteps } from "../constants/setup-steps.ts";
import { oldestRemoteUpstream } from "../lib/setup-progress.ts";
import { REVIEW_COPY } from "../messages/get-started.messages.ts";
import { EarlierStepNotice } from "./earlier-step-notice.tsx";
import { ServerToolsReview } from "./server-tools-review.tsx";
import { SetupStepCard } from "./setup-step-card.tsx";
import { StepActions } from "./step-actions.tsx";

export interface IReviewToolsStepProps {
  readonly workspaceId: string;
  readonly upstreams: readonly IUpstreamSummary[];
  /** Owned by the page, as the sync starts when the step before this one ends. */
  readonly sync: ReturnType<typeof useSyncTools>;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onOpenTool: (toolId: string) => void;
  readonly onOpenUpstream: (upstreamId: string) => void;
  readonly onOpenStep: (step: SetupStep) => void;
}

export function ReviewToolsStep({
  workspaceId,
  upstreams,
  sync,
  headingRef,
  onOpenTool,
  onOpenUpstream,
  onOpenStep,
}: IReviewToolsStepProps) {
  const server = oldestRemoteUpstream(upstreams);
  const openNextStep = () => {
    onOpenStep(SetupSteps.AGENT_AND_KEY);
  };

  if (server !== undefined) {
    return (
      <ServerToolsReview
        key={server.id}
        workspaceId={workspaceId}
        server={server}
        sync={sync}
        headingRef={headingRef}
        onOpenTool={onOpenTool}
        onOpenUpstream={onOpenUpstream}
        onContinue={openNextStep}
      />
    );
  }

  return (
    <SetupStepCard
      step={SetupSteps.REVIEW_TOOLS}
      description={upstreams.length === 0 ? REVIEW_COPY.held : REVIEW_COPY.nothing}
      headingRef={headingRef}
    >
      {upstreams.length === 0 ? (
        <EarlierStepNotice
          title="Connect an upstream first"
          step={SetupSteps.CONNECT_UPSTREAM}
          onOpenStep={onOpenStep}
        />
      ) : (
        <Banner
          tone="neutral"
          title="Nothing to review"
          message="Vetoflux can’t list a local server’s tools, and a model provider has none. You name local tools in the agent’s grant."
        />
      )}
      <StepActions>
        <Button icon={<IconChevronRight size={16} />} onClick={openNextStep}>
          Continue
        </Button>
      </StepActions>
    </SetupStepCard>
  );
}
