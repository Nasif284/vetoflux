import type { ReactNode } from "react";
import { AppSidebar, SidebarItem, SidebarSection } from "../../../shared/ui/app-sidebar.tsx";
import { IconAgents } from "../../../shared/ui/icons/agents.tsx";
import { IconPolicies } from "../../../shared/ui/icons/policies.tsx";
import { IconSettings } from "../../../shared/ui/icons/settings.tsx";
import { IconTools } from "../../../shared/ui/icons/tools.tsx";
import { IconUpstreams } from "../../../shared/ui/icons/upstreams.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";
import type {
  ICurrentWorkspace,
  IMeUserSummary,
  IWorkspaceSummary,
} from "../interfaces/workspaces.interfaces.ts";
import { AccountMenu } from "./account-menu.tsx";
import { WorkspaceSwitcherMenu } from "./workspace-switcher-menu.tsx";

export type WorkspaceNavItem = "agents" | "upstreams" | "tools" | "policies" | "settings";

export interface IWorkspaceShellProps {
  readonly workspace: ICurrentWorkspace | null;
  readonly workspaces: readonly IWorkspaceSummary[];
  readonly user: IMeUserSummary;
  readonly activeItem: WorkspaceNavItem | null;
  readonly onSelectWorkspace: (slug: string) => void;
  readonly onCreateWorkspace: () => void;
  readonly onNavigateMembers: () => void;
  /** Left out when no workspace is open: then there are no agents to go to. */
  readonly onNavigateAgents?: () => void;
  readonly onNavigateUpstreams?: () => void;
  readonly onNavigateTools?: () => void;
  readonly onNavigatePolicies?: () => void;
  /** Beside Tools: how many wait for a review. */
  readonly toolsCount?: ReactNode;
  /** Beside Policies: "Draft" while a draft exists. */
  readonly policiesBadge?: ReactNode;
  /** Above every section. */
  readonly setupItem?: ReactNode;
  readonly children: ReactNode;
}

export function WorkspaceShell({
  workspace,
  workspaces,
  user,
  activeItem,
  onSelectWorkspace,
  onCreateWorkspace,
  onNavigateMembers,
  onNavigateAgents,
  onNavigateUpstreams,
  onNavigateTools,
  onNavigatePolicies,
  toolsCount,
  policiesBadge,
  setupItem,
  children,
}: IWorkspaceShellProps) {
  const displayWorkspaceName = workspace?.name ?? workspaces[0]?.name ?? "Select workspace";
  const displayWorkspaceSlug = workspace?.slug ?? workspaces[0]?.slug ?? "";
  const displayWorkspaceRole = workspace?.myRole ?? workspaces[0]?.role;

  return (
    <div className="flex min-h-screen w-full bg-bg-page">
      <AppSidebar
        header={
          <>
            <div className="flex w-full items-start p-8">
              <Logo variant="horizontal" size="md" />
            </div>
            <WorkspaceSwitcherMenu
              currentName={displayWorkspaceName}
              currentSlug={displayWorkspaceSlug}
              currentRole={displayWorkspaceRole}
              workspaces={workspaces}
              onSelectWorkspace={onSelectWorkspace}
              onCreateWorkspace={onCreateWorkspace}
            />
            <div className="h-[8px] w-full shrink-0" />
          </>
        }
      >
        {setupItem}
        {onNavigateAgents !== undefined ? (
          <>
            <SidebarSection label="Configure" />
            <SidebarItem
              label="Agents"
              icon={<IconAgents size={16} />}
              active={activeItem === "agents"}
              onClick={onNavigateAgents}
            />
            <SidebarItem
              label="Upstreams"
              icon={<IconUpstreams size={16} />}
              active={activeItem === "upstreams"}
              onClick={onNavigateUpstreams}
            />
            <SidebarItem
              label="Tools"
              icon={<IconTools size={16} />}
              active={activeItem === "tools"}
              count={toolsCount}
              onClick={onNavigateTools}
            />
            <SidebarItem
              label="Policies"
              icon={<IconPolicies size={16} />}
              active={activeItem === "policies"}
              count={policiesBadge}
              onClick={onNavigatePolicies}
            />
          </>
        ) : null}
        <div className="flex-1" />
        <SidebarItem
          label="Settings"
          icon={<IconSettings size={16} />}
          active={activeItem === "settings"}
          onClick={onNavigateMembers}
        />
        <AccountMenu
          displayName={user.displayName}
          email={user.email}
          role={displayWorkspaceRole}
        />
      </AppSidebar>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
