import { useLocation, useNavigate } from "react-router";
import { SidebarItem } from "../../../shared/ui/app-sidebar.tsx";
import { IconCheckCircle } from "../../../shared/ui/icons/check-circle.tsx";
import { SidebarCount } from "../../../shared/ui/sidebar-count.tsx";
import { canManageAgents, useCurrentWorkspace } from "../../workspaces/index.ts";
import { SETUP_STEP_VALUES } from "../constants/setup-steps.ts";
import { useSetupProgress } from "../hooks/use-setup-progress.ts";

export interface IGetStartedNavItemProps {
  readonly buildGetStartedPath: (slug: string) => string;
}

export function GetStartedNavItem({ buildGetStartedPath }: IGetStartedNavItemProps) {
  const { workspaceId, slug, myRole } = useCurrentWorkspace();

  return canManageAgents(myRole) ? (
    <SetupItem workspaceId={workspaceId} path={buildGetStartedPath(slug)} />
  ) : null;
}

interface ISetupItemProps {
  readonly workspaceId: string;
  readonly path: string;
}

function SetupItem({ workspaceId, path }: ISetupItemProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { status, done } = useSetupProgress(workspaceId);
  const stepsLeft = status === "known" ? SETUP_STEP_VALUES.length - done.length : undefined;
  const isOpen = pathname === path;

  if (!isOpen && (status === "loading" || stepsLeft === 0)) {
    return null;
  }
  return (
    <SidebarItem
      label="Get started"
      icon={<IconCheckCircle size={16} />}
      active={isOpen}
      count={<SidebarCount value={stepsLeft} />}
      onClick={() => {
        void navigate(path);
      }}
    />
  );
}
