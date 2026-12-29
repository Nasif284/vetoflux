import { useNavigate } from "react-router";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconBox } from "../../../shared/ui/icons/box.tsx";
import { WorkspacePage } from "../../workspaces/index.ts";

export interface IToolNotFoundProps {
  readonly toolsPath: string;
}

export function ToolNotFound({ toolsPath }: IToolNotFoundProps) {
  const navigate = useNavigate();

  return (
    <WorkspacePage breadcrumb={{ section: "Tools", current: "Not found" }}>
      <EmptyState
        icon={<IconBox size={20} />}
        title="Tool not found"
        message="It may have been removed by the server."
        action={
          <Button
            onClick={() => {
              void navigate(toolsPath);
            }}
          >
            Back to tools
          </Button>
        }
      />
    </WorkspacePage>
  );
}
