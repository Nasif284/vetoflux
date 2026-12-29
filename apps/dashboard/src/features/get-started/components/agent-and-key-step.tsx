import type { Ref } from "react";
import { Link } from "react-router";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import type { IAgentDetail, IAgentKeySummary } from "../../agents/index.ts";
import type { IUpstreamSummary } from "../../upstreams/index.ts";
import { type SetupStep, SetupSteps } from "../constants/setup-steps.ts";
import { useReplacedAgent } from "../hooks/use-replaced-agent.ts";
import { AgentAccessSection } from "./agent-access-section.tsx";
import { AgentKeySection } from "./agent-key-section.tsx";
import { CreateSetupAgentForm } from "./create-setup-agent-form.tsx";
import { SetupStepCard } from "./setup-step-card.tsx";
import { StepActions } from "./step-actions.tsx";

export interface IAgentAndKeyStepProps {
  readonly workspaceId: string;
  /** Null when there is no agent, undefined while it loads. */
  readonly agent: IAgentDetail | null | undefined;
  readonly keys: readonly IAgentKeySummary[] | undefined;
  readonly upstreams: readonly IUpstreamSummary[];
  readonly isReady: boolean;
  readonly hasOtherAgents: boolean;
  readonly agentsPath: string;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly buildUpstreamPath: (upstreamId: string) => string;
  readonly onManageKeys: (agentId: string) => void;
  readonly onOpenStep: (step: SetupStep) => void;
}

const CREATE_DESCRIPTION =
  "An agent is one AI application in your code. It gets its own key, its own limits and its own line in every report.";

function describe(agent: IAgentDetail | null | undefined, isReady: boolean): string {
  if (agent === null || agent === undefined) {
    return CREATE_DESCRIPTION;
  }
  return isReady
    ? `${agent.name} is ready. You can change all of this later on its own page.`
    : `${agent.name} is created. Choose what it can reach, then create its key.`;
}

export function AgentAndKeyStep({
  workspaceId,
  agent,
  keys,
  upstreams,
  isReady,
  hasOtherAgents,
  agentsPath,
  headingRef,
  buildUpstreamPath,
  onManageKeys,
  onOpenStep,
}: IAgentAndKeyStepProps) {
  const replacedName = useReplacedAgent(agent);

  function renderContent() {
    if (agent === undefined) {
      return <Spinner size="sm" label="Loading the agent" />;
    }
    if (agent === null) {
      return <CreateSetupAgentForm workspaceId={workspaceId} />;
    }
    return (
      <>
        {replacedName !== null ? (
          <Banner
            tone="held"
            title={`Setup is now about ${agent.name}`}
            message={`${replacedName} was archived. Everything below belongs to ${agent.name}.`}
          />
        ) : null}
        {hasOtherAgents ? (
          <p className="text-small text-text-secondary">
            {`This is about ${agent.name}, your oldest agent. Set up the others on `}
            <Link to={agentsPath} className="text-text-primary underline">
              Agents
            </Link>
            .
          </p>
        ) : null}
        {/* Security: an open form must never go on for another agent. */}
        <AgentAccessSection
          key={`access-${agent.id}`}
          workspaceId={workspaceId}
          agent={agent}
          upstreams={upstreams}
          buildUpstreamPath={buildUpstreamPath}
          onOpenStep={onOpenStep}
        />
        <AgentKeySection
          key={`key-${agent.id}`}
          workspaceId={workspaceId}
          agent={agent}
          keys={keys}
          onManageKeys={onManageKeys}
        />
        <StepActions reason={isReady ? undefined : "Set a grant and create a key first"}>
          <Button
            icon={<IconChevronRight size={16} />}
            disabled={!isReady}
            onClick={() => {
              onOpenStep(SetupSteps.CONNECT_CODE);
            }}
          >
            Continue
          </Button>
        </StepActions>
      </>
    );
  }

  return (
    <SetupStepCard
      step={SetupSteps.AGENT_AND_KEY}
      description={describe(agent, isReady)}
      headingRef={headingRef}
    >
      {renderContent()}
    </SetupStepCard>
  );
}
