import type { ReactNode } from "react";
import { AppSidebar, SidebarItem } from "../../../shared/ui/app-sidebar.tsx";
import { AppTopBar } from "../../../shared/ui/app-top-bar.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import { IconSettings } from "../../../shared/ui/icons/settings.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";
import type {
  CurrentWorkspace,
  MeUserSummary,
  WorkspaceSummary,
} from "../interfaces/workspaces.interfaces.ts";
import { AccountMenu } from "./account-menu.tsx";
import { WorkspaceSwitcherMenu } from "./workspace-switcher-menu.tsx";

export interface WorkspaceShellProps {
  readonly workspace: CurrentWorkspace | null;
  readonly workspaces: readonly WorkspaceSummary[];
  readonly user: MeUserSummary;
  readonly onSelectWorkspace: (slug: string) => void;
  readonly onCreateWorkspace: () => void;
  readonly onNavigateMembers: () => void;
  readonly children: ReactNode;
}

export function WorkspaceShell({
  workspace,
  workspaces,
  user,
  onSelectWorkspace,
  onCreateWorkspace,
  onNavigateMembers,
  children,
}: WorkspaceShellProps) {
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
        <div className="flex-1" />
        <SidebarItem
          label="Settings"
          icon={<IconSettings size={16} />}
          active
          onClick={onNavigateMembers}
        />
        <AccountMenu
          displayName={user.displayName}
          email={user.email}
          role={displayWorkspaceRole}
        />
      </AppSidebar>
      <div className="flex min-w-0 flex-1 flex-col">
        <AppTopBar
          left={
            <nav aria-label="Breadcrumb" className="flex items-center gap-6">
              <span className="text-body text-text-secondary">Settings</span>
              <IconChevronRight size={14} className="text-text-secondary" />
              <span className="text-body-medium text-text-primary">Members</span>
            </nav>
          }
        />
        <main className="flex flex-1 flex-col gap-24 px-32 py-24">{children}</main>
      </div>
    </div>
  );
}
