import type { Ref } from "react";
import { useNavigate } from "react-router";
import { AgentTabs } from "../../agents/index.ts";
import { FROM_GET_STARTED } from "../../tools/index.ts";
import type { IUpstreamSummary, useSyncTools } from "../../upstreams/index.ts";
import { type SetupStep, SetupSteps } from "../constants/setup-steps.ts";
import type { ISetupProgress } from "../hooks/use-setup-progress.ts";
import { AgentAndKeyStep } from "./agent-and-key-step.tsx";
import { ConnectCodeStep } from "./connect-code-step.tsx";
import { ConnectUpstreamStep } from "./connect-upstream-step.tsx";
import { ReviewToolsStep } from "./review-tools-step.tsx";

export interface ISetupPaths {
  readonly addUpstream: string;
  readonly agents: string;
  readonly buildUpstream: (upstreamId: string) => string;
  readonly buildTool: (toolId: string) => string;
  readonly buildAgent: (agentId: string) => string;
}

export interface IOpenSetupStepProps {
  readonly step: SetupStep;
  readonly workspaceId: string;
  readonly progress: ISetupProgress;
  readonly upstreams: readonly IUpstreamSummary[];
  readonly sync: ReturnType<typeof useSyncTools>;
  readonly gatewayUrl: string | null;
  readonly paths: ISetupPaths;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onUpstreamSaved: (upstream: IUpstreamSummary) => void;
  readonly onOpenStep: (step: SetupStep) => void;
}

export function OpenSetupStep({
  step,
  workspaceId,
  progress,
  upstreams,
  sync,
  gatewayUrl,
  paths,
  headingRef,
  onUpstreamSaved,
  onOpenStep,
}: IOpenSetupStepProps) {
  const navigate = useNavigate();
  const { agent, keys, done } = progress;

  switch (step) {
    case SetupSteps.CONNECT_UPSTREAM:
      return (
        <ConnectUpstreamStep
          workspaceId={workspaceId}
          upstreams={upstreams}
          headingRef={headingRef}
          onSaved={onUpstreamSaved}
          onAddAnother={() => {
            void navigate(paths.addUpstream);
          }}
          onContinue={() => {
            onOpenStep(SetupSteps.REVIEW_TOOLS);
          }}
        />
      );
    case SetupSteps.REVIEW_TOOLS:
      return (
        <ReviewToolsStep
          workspaceId={workspaceId}
          upstreams={upstreams}
          sync={sync}
          headingRef={headingRef}
          onOpenTool={(toolId) => {
            void navigate(`${paths.buildTool(toolId)}?from=${FROM_GET_STARTED}`);
          }}
          onOpenUpstream={(upstreamId) => {
            void navigate(paths.buildUpstream(upstreamId));
          }}
          onOpenStep={onOpenStep}
        />
      );
    case SetupSteps.AGENT_AND_KEY:
      return (
        <AgentAndKeyStep
          workspaceId={workspaceId}
          agent={agent}
          keys={keys}
          upstreams={upstreams}
          isReady={done.includes(SetupSteps.AGENT_AND_KEY)}
          hasOtherAgents={progress.hasOtherAgents}
          agentsPath={paths.agents}
          headingRef={headingRef}
          buildUpstreamPath={paths.buildUpstream}
          onManageKeys={(agentId) => {
            void navigate(`${paths.buildAgent(agentId)}?tab=${AgentTabs.KEYS}`);
          }}
          onOpenStep={onOpenStep}
        />
      );
    case SetupSteps.CONNECT_CODE:
      return (
        <ConnectCodeStep
          agent={agent}
          keys={keys}
          upstreams={upstreams}
          done={done}
          gatewayUrl={gatewayUrl}
          headingRef={headingRef}
          onOpenAgent={(agentId) => {
            void navigate(paths.buildAgent(agentId));
          }}
          onOpenStep={onOpenStep}
        />
      );
  }
}
