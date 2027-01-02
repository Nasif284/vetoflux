import { useEffect, useRef, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Outlet, useLocation, useNavigate, useParams } from "react-router";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";
import { workspacesQueryKeys } from "../hooks/query-keys.ts";
import { CurrentWorkspaceContext } from "../hooks/use-current-workspace.ts";
import { useMe } from "../hooks/use-me.ts";
import { useWorkspaceBySlug } from "../hooks/use-workspace-by-slug.ts";
import { mapWorkspaceLoadError } from "../messages/workspaces.messages.ts";
import { WorkspacePage } from "./workspace-page.tsx";
import { type WorkspaceNavItem, WorkspaceShell } from "./workspace-shell.tsx";
import { WorkspaceUnavailable } from "./workspace-unavailable.tsx";

export interface IWorkspaceLayoutProps {
  readonly appPath: string;
  readonly buildMembersPath: (slug: string) => string;
  readonly buildNewWorkspacePath: (slug?: string) => string;
  readonly buildAgentsPath: (slug: string) => string;
  readonly buildUpstreamsPath: (slug: string) => string;
  readonly buildToolsPath: (slug: string) => string;
  readonly buildPoliciesPath: (slug: string) => string;
  readonly toolsCount: ReactNode;
  readonly policiesBadge?: ReactNode;
  /** The Get started item, which decides by itself whether it shows. */
  readonly setupItem: ReactNode;
}

function isInside(pathname: string, sectionPath: string): boolean {
  return pathname === sectionPath || pathname.startsWith(`${sectionPath}/`);
}

export function WorkspaceLayout({
  appPath,
  buildMembersPath,
  buildNewWorkspacePath,
  buildAgentsPath,
  buildUpstreamsPath,
  buildToolsPath,
  buildPoliciesPath,
  toolsCount,
  policiesBadge,
  setupItem,
}: IWorkspaceLayoutProps) {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const meQuery = useMe();
  const resolution = useWorkspaceBySlug(slug);
  const previousWorkspaceIdRef = useRef<string | null>(null);

  const currentWorkspaceId =
    resolution.status === "ready" ? resolution.workspace.workspaceId : null;

  useEffect(() => {
    const previousId = previousWorkspaceIdRef.current;
    if (previousId !== null && currentWorkspaceId !== null && previousId !== currentWorkspaceId) {
      const scopeKey = workspacesQueryKeys.scope(previousId);
      void queryClient.cancelQueries({ queryKey: scopeKey });
      queryClient.removeQueries({ queryKey: scopeKey });
    }
    if (currentWorkspaceId !== null) {
      previousWorkspaceIdRef.current = currentWorkspaceId;
    }
  }, [currentWorkspaceId, queryClient]);

  if (resolution.status === "loading" || meQuery.isPending) {
    return (
      <div className="flex min-h-screen w-full bg-bg-page" aria-label="Loading workspace">
        <aside className="flex w-sidebar shrink-0 flex-col gap-16 border-r border-border-default bg-bg-subtle p-16">
          <div className="h-[24px] w-[112px] animate-pulse rounded-sm bg-bg-muted" />
          <div className="h-[44px] w-full animate-pulse rounded-md bg-bg-muted" />
        </aside>
        <div className="flex flex-1 flex-col gap-24 p-32">
          <div className="h-[24px] w-[160px] animate-pulse rounded-sm bg-bg-subtle" />
          <div className="h-[16px] w-[280px] animate-pulse rounded-sm bg-bg-subtle" />
          <div className="h-[180px] w-full animate-pulse rounded-md bg-bg-subtle" />
        </div>
      </div>
    );
  }

  if (resolution.status === "unavailable" && meQuery.data !== undefined) {
    return (
      <WorkspaceShell
        workspace={null}
        workspaces={meQuery.data.workspaces}
        user={meQuery.data.user}
        activeItem={null}
        onSelectWorkspace={(nextSlug) => {
          void navigate(buildMembersPath(nextSlug));
        }}
        onCreateWorkspace={() => {
          void navigate(buildNewWorkspacePath());
        }}
        onNavigateMembers={() => {
          void navigate(appPath);
        }}
      >
        <WorkspacePage>
          <WorkspaceUnavailable
            onGoHome={() => {
              void navigate(appPath, { replace: true });
            }}
          />
        </WorkspacePage>
      </WorkspaceShell>
    );
  }

  if (resolution.status === "unavailable") {
    return (
      <WorkspaceUnavailable
        onGoHome={() => {
          void navigate(appPath, { replace: true });
        }}
      />
    );
  }

  if (resolution.status === "error") {
    const loadError = mapWorkspaceLoadError(resolution.error);
    const errorBanner = (
      <Banner
        tone={loadError.tone}
        title={loadError.title}
        message={loadError.message}
        action={
          <Button variant="ghost" size="sm" onClick={resolution.retry}>
            Retry
          </Button>
        }
      />
    );
    if (meQuery.data !== undefined) {
      return (
        <WorkspaceShell
          workspace={null}
          workspaces={meQuery.data.workspaces}
          user={meQuery.data.user}
          activeItem={null}
          onSelectWorkspace={(nextSlug) => {
            void navigate(buildMembersPath(nextSlug));
          }}
          onCreateWorkspace={() => {
            void navigate(buildNewWorkspacePath());
          }}
          onNavigateMembers={() => {
            void navigate(appPath);
          }}
        >
          <WorkspacePage>{errorBanner}</WorkspacePage>
        </WorkspaceShell>
      );
    }
    return (
      <div className="flex min-h-screen flex-col justify-between bg-bg-page px-48 py-40">
        <header className="flex w-full items-center">
          <Logo variant="horizontal" size="md" />
        </header>
        <main className="flex flex-1 items-center justify-center py-32">
          <div className="w-full max-w-[420px]">{errorBanner}</div>
        </main>
        <footer className="flex w-full items-center">
          <p className="text-small text-text-tertiary">© 2026 Vetoflux</p>
        </footer>
      </div>
    );
  }

  if (meQuery.data === undefined) {
    return null;
  }

  const workspace = resolution.workspace;
  const sections: readonly { readonly item: WorkspaceNavItem; readonly path: string }[] = [
    { item: "agents", path: buildAgentsPath(workspace.slug) },
    { item: "upstreams", path: buildUpstreamsPath(workspace.slug) },
    { item: "tools", path: buildToolsPath(workspace.slug) },
    { item: "policies", path: buildPoliciesPath(workspace.slug) },
    { item: "settings", path: buildMembersPath(workspace.slug) },
  ];
  const activeItem = sections.find(({ path }) => isInside(pathname, path))?.item ?? null;

  return (
    <CurrentWorkspaceContext.Provider value={workspace}>
      <WorkspaceShell
        workspace={workspace}
        workspaces={meQuery.data.workspaces}
        user={meQuery.data.user}
        activeItem={activeItem}
        onSelectWorkspace={(nextSlug) => {
          void navigate(buildMembersPath(nextSlug));
        }}
        onCreateWorkspace={() => {
          void navigate(buildNewWorkspacePath(workspace.slug));
        }}
        onNavigateMembers={() => {
          void navigate(buildMembersPath(workspace.slug));
        }}
        onNavigateAgents={() => {
          void navigate(buildAgentsPath(workspace.slug));
        }}
        onNavigateUpstreams={() => {
          void navigate(buildUpstreamsPath(workspace.slug));
        }}
        onNavigateTools={() => {
          void navigate(buildToolsPath(workspace.slug));
        }}
        onNavigatePolicies={() => {
          void navigate(buildPoliciesPath(workspace.slug));
        }}
        toolsCount={toolsCount}
        policiesBadge={policiesBadge}
        setupItem={setupItem}
      >
        <Outlet />
      </WorkspaceShell>
    </CurrentWorkspaceContext.Provider>
  );
}
