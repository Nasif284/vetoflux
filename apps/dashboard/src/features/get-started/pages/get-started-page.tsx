import { useSearchParams } from "react-router";
import { Banner } from "../../../shared/ui/banner.tsx";
import {
  canManageAgents,
  type ICurrentWorkspace,
  useCurrentWorkspace,
  WorkspacePage,
} from "../../workspaces/index.ts";
import { SetupGuide } from "../components/setup-guide.tsx";
import { SETUP_STEP_VALUES, SetupSteps } from "../constants/setup-steps.ts";
import { useSetupProgress } from "../hooks/use-setup-progress.ts";
import { parseSetupStep } from "../validators/setup-step.schema.ts";

export interface IGetStartedPageProps {
  /** Null when the build holds an address that can't be used. */
  readonly gatewayUrl: string | null;
  readonly buildAddUpstreamPath: (slug: string) => string;
  readonly buildUpstreamPath: (slug: string, upstreamId: string) => string;
  readonly buildToolPath: (slug: string, toolId: string) => string;
  readonly buildAgentsPath: (slug: string) => string;
  readonly buildAgentPath: (slug: string, agentId: string) => string;
}

export function GetStartedPage(props: IGetStartedPageProps) {
  const workspace = useCurrentWorkspace();

  return (
    <WorkspacePage breadcrumb={{ section: workspace.name, current: "Get started" }}>
      {canManageAgents(workspace.myRole) ? (
        <Setup key={workspace.workspaceId} {...props} workspace={workspace} />
      ) : (
        <>
          <SetupHeader />
          <Banner
            tone="neutral"
            title="Only owners and admins set up a workspace"
            message="You can still look at agents, upstreams and tools from the sidebar."
          />
        </>
      )}
    </WorkspacePage>
  );
}

function SetupHeader({ doneCount }: { readonly doneCount?: number }) {
  return (
    <div className="flex w-full items-end gap-16">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <h1 className="text-heading-1 text-text-primary">Get started</h1>
        <p className="text-body text-text-secondary">
          Four steps to your first protected call. Progress is saved as you go, so you can leave and
          come back.
        </p>
      </div>
      {doneCount !== undefined ? (
        <p className="shrink-0 text-small-medium text-text-secondary">
          {`${String(doneCount)} of ${String(SETUP_STEP_VALUES.length)} done`}
        </p>
      ) : null}
    </div>
  );
}

interface ISetupProps extends IGetStartedPageProps {
  readonly workspace: ICurrentWorkspace;
}

function Setup({
  workspace: { workspaceId, slug },
  gatewayUrl,
  buildAddUpstreamPath,
  buildUpstreamPath,
  buildToolPath,
  buildAgentsPath,
  buildAgentPath,
}: ISetupProps) {
  const [searchParams] = useSearchParams();
  const chosenStep = parseSetupStep(searchParams.get("step"));
  const progress = useSetupProgress(workspaceId, {
    rereadKeysOnFocus: chosenStep === SetupSteps.CONNECT_CODE,
  });

  return (
    <>
      <SetupHeader doneCount={progress.status === "known" ? progress.done.length : undefined} />
      <SetupGuide
        workspaceId={workspaceId}
        progress={progress}
        chosenStep={chosenStep}
        gatewayUrl={gatewayUrl}
        paths={{
          addUpstream: buildAddUpstreamPath(slug),
          agents: buildAgentsPath(slug),
          buildUpstream: (upstreamId) => buildUpstreamPath(slug, upstreamId),
          buildTool: (toolId) => buildToolPath(slug, toolId),
          buildAgent: (agentId) => buildAgentPath(slug, agentId),
        }}
      />
    </>
  );
}
