import { SidebarCount } from "../../../shared/ui/sidebar-count.tsx";
import { useCurrentWorkspace } from "../../workspaces/index.ts";
import { ToolStatuses } from "../constants/tool-statuses.ts";
import { useToolCount } from "../hooks/use-tool-count.ts";

export function HeldToolsCount() {
  const { workspaceId } = useCurrentWorkspace();
  const heldQuery = useToolCount(workspaceId, { status: ToolStatuses.HELD, upstreamId: null });

  return <SidebarCount value={heldQuery.isError ? undefined : heldQuery.data} />;
}
