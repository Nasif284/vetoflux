import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Outlet, useNavigate, useParams } from "react-router";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import { workspacesQueryKeys } from "../hooks/query-keys.ts";
import { CurrentWorkspaceContext } from "../hooks/use-current-workspace.ts";
import { useMe } from "../hooks/use-me.ts";
import { useWorkspaceBySlug } from "../hooks/use-workspace-by-slug.ts";
import { WorkspaceShell } from "./workspace-shell.tsx";

export interface WorkspaceLayoutProps {
  readonly buildMembersPath: (slug: string) => string;
  readonly buildNewWorkspacePath: (slug: string) => string;
}

export function WorkspaceLayout({
  buildMembersPath,
  buildNewWorkspacePath,
}: WorkspaceLayoutProps) {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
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
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Spinner size="md" />
      </div>
    );
  }

  if (resolution.status !== "ready" || meQuery.data === undefined) {
    return null;
  }

  const workspace = resolution.workspace;

  return (
    <CurrentWorkspaceContext.Provider value={workspace}>
      <WorkspaceShell
        workspace={workspace}
        workspaces={meQuery.data.workspaces}
        user={meQuery.data.user}
        onSelectWorkspace={(nextSlug) => {
          void navigate(buildMembersPath(nextSlug));
        }}
        onCreateWorkspace={() => {
          void navigate(buildNewWorkspacePath(workspace.slug));
        }}
        onNavigateMembers={() => {
          void navigate(buildMembersPath(workspace.slug));
        }}
      >
        <Outlet />
      </WorkspaceShell>
    </CurrentWorkspaceContext.Provider>
  );
}
