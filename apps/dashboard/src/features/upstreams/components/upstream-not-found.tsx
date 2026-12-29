import { useNavigate } from "react-router";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconUpstreams } from "../../../shared/ui/icons/upstreams.tsx";
import { WorkspacePage } from "../../workspaces/index.ts";
import { ErrorBanner } from "./error-banner.tsx";

export interface IUpstreamNotFoundProps {
  readonly upstreamsPath: string;
  readonly notice?: IDisplayError | null;
}

export function UpstreamNotFound({ upstreamsPath, notice }: IUpstreamNotFoundProps) {
  const navigate = useNavigate();

  return (
    <WorkspacePage breadcrumb={{ section: "Upstreams", current: "Not found" }}>
      <ErrorBanner error={notice} />
      <EmptyState
        icon={<IconUpstreams size={20} />}
        title="Upstream not found"
        message="It was archived, it doesn’t exist in this workspace, or the link is wrong."
        action={
          <Button
            onClick={() => {
              void navigate(upstreamsPath);
            }}
          >
            Back to upstreams
          </Button>
        }
      />
    </WorkspacePage>
  );
}
