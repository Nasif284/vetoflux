import { useNavigate } from "react-router";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconAgents } from "../../../shared/ui/icons/agents.tsx";
import { WorkspacePage } from "../../workspaces/index.ts";

export interface IAgentNotFoundProps {
  readonly agentsPath: string;
}

export function AgentNotFound({ agentsPath }: IAgentNotFoundProps) {
  const navigate = useNavigate();

  return (
    <WorkspacePage breadcrumb={{ section: "Agents", current: "Not found" }}>
      <EmptyState
        icon={<IconAgents size={20} />}
        title="Agent not found"
        message="It doesn’t exist in this workspace, or the link is wrong."
        action={
          <Button
            onClick={() => {
              void navigate(agentsPath);
            }}
          >
            Go to Agents
          </Button>
        }
      />
    </WorkspacePage>
  );
}
