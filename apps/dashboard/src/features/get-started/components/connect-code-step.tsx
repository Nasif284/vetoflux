import type { Ref } from "react";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import type { IAgentDetail, IAgentKeySummary } from "../../agents/index.ts";
import type { IUpstreamSummary } from "../../upstreams/index.ts";
import { SETUP_STEP_VALUES, type SetupStep, SetupSteps } from "../constants/setup-steps.ts";
import { isActiveKey, lastUse } from "../lib/setup-progress.ts";
import { firstCallCopy } from "../messages/get-started.messages.ts";
import { ClientSnippet } from "./client-snippet.tsx";
import { EarlierStepNotice } from "./earlier-step-notice.tsx";
import { SetupStepCard } from "./setup-step-card.tsx";
import { StepActions } from "./step-actions.tsx";

export interface IConnectCodeStepProps {
  /** Null when there is no agent, undefined while it loads. */
  readonly agent: IAgentDetail | null | undefined;
  readonly keys: readonly IAgentKeySummary[] | undefined;
  readonly upstreams: readonly IUpstreamSummary[];
  readonly done: readonly SetupStep[];
  readonly gatewayUrl: string | null;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onOpenAgent: (agentId: string) => void;
  readonly onOpenStep: (step: SetupStep) => void;
}

const DESCRIPTION =
  "Two environment variables and a few changed lines. Tool names, arguments and responses stay the same.";

export function ConnectCodeStep({
  agent,
  keys,
  upstreams,
  done,
  gatewayUrl,
  headingRef,
  onOpenAgent,
  onOpenStep,
}: IConnectCodeStepProps) {
  function renderContent() {
    if (agent === undefined || keys === undefined) {
      return <Spinner size="sm" label="Loading the agent" />;
    }
    const usedAt = lastUse(keys);
    // No call can come without an active key, unless the first one is already here.
    const needsKey = usedAt === null && !keys.some(isActiveKey);
    if (agent === null || agent.grants.length === 0 || needsKey) {
      return (
        <EarlierStepNotice
          title={agent === null ? "Create an agent first" : "Set a grant and create a key first"}
          step={SetupSteps.AGENT_AND_KEY}
          onOpenStep={onOpenStep}
        />
      );
    }
    const granted = upstreams.filter(({ id }) =>
      agent.grants.some(({ upstreamId }) => upstreamId === id),
    );
    return (
      <>
        <ClientSnippet granted={granted} gatewayUrl={gatewayUrl} />
        {usedAt === null ? (
          <Banner
            tone="info"
            title="Waiting for the first call"
            message="A first call can take a while to show here. You can leave this page and come back."
          />
        ) : (
          <Banner
            tone="approved"
            title="First call received"
            message={firstCallCopy(agent.name, usedAt, done.length === SETUP_STEP_VALUES.length)}
          />
        )}
        <StepActions>
          <Button
            variant={usedAt === null ? "secondary" : "primary"}
            icon={<IconChevronRight size={16} />}
            onClick={() => {
              onOpenAgent(agent.id);
            }}
          >
            {usedAt === null ? "Open agent" : "Finish"}
          </Button>
        </StepActions>
      </>
    );
  }

  return (
    <SetupStepCard step={SetupSteps.CONNECT_CODE} description={DESCRIPTION} headingRef={headingRef}>
      {renderContent()}
    </SetupStepCard>
  );
}
