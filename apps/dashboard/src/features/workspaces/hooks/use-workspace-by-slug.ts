import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import type { ICurrentWorkspace } from "../interfaces/workspaces.interfaces.ts";
import { workspaceIdSchema, workspaceSlugSchema } from "../validators/workspace-slug.schema.ts";
import { workspacesQueryKeys } from "./query-keys.ts";
import { useMe } from "./use-me.ts";
import { useWorkspacesService } from "./use-workspaces-service.ts";

export type WorkspaceResolution =
  | { readonly status: "loading" }
  | { readonly status: "unavailable" }
  | { readonly status: "error"; readonly error: unknown; readonly retry: () => void }
  | { readonly status: "ready"; readonly workspace: ICurrentWorkspace };

function isUnavailableApiError(error: unknown): boolean {
  const classified = classifyError(error);
  return (
    classified.kind === "api" &&
    (classified.error.status === 403 || classified.error.status === 404)
  );
}

export function useWorkspaceBySlug(slug: string | undefined): WorkspaceResolution {
  const queryClient = useQueryClient();
  const workspacesService = useWorkspacesService();
  const meQuery = useMe();

  const validSlug = slug !== undefined && workspaceSlugSchema.safeParse(slug).success;
  const matchedEntry =
    validSlug && meQuery.data !== undefined
      ? meQuery.data.workspaces.find((ws) => ws.slug === slug)
      : undefined;
  const workspaceId =
    matchedEntry !== undefined && workspaceIdSchema.safeParse(matchedEntry.id).success
      ? matchedEntry.id
      : undefined;

  const workspaceQuery = useQuery({
    queryKey: workspacesQueryKeys.workspace(workspaceId ?? ""),
    queryFn: ({ signal }) => workspacesService.getWorkspace(workspaceId ?? "", signal),
    enabled: workspaceId !== undefined,
    retry: (failureCount, error) => !isUnavailableApiError(error) && failureCount < 1,
  });

  const unavailableFromApi = workspaceQuery.isError && isUnavailableApiError(workspaceQuery.error);

  useEffect(() => {
    if (unavailableFromApi) {
      void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me });
    }
  }, [unavailableFromApi, queryClient]);

  if (!validSlug) {
    return { status: "unavailable" };
  }
  if (meQuery.isPending) {
    return { status: "loading" };
  }
  // A failed reload keeps the page: it may be showing a new key that nobody has copied yet.
  if (meQuery.isError && meQuery.data === undefined) {
    return {
      status: "error",
      error: meQuery.error,
      retry: () => {
        void meQuery.refetch();
      },
    };
  }
  if (workspaceId === undefined || unavailableFromApi) {
    return { status: "unavailable" };
  }
  if (workspaceQuery.isPending) {
    return { status: "loading" };
  }
  if (workspaceQuery.data === undefined) {
    return {
      status: "error",
      error: workspaceQuery.error,
      retry: () => {
        void workspaceQuery.refetch();
      },
    };
  }

  return {
    status: "ready",
    workspace: {
      workspaceId: workspaceQuery.data.id,
      slug: workspaceQuery.data.slug,
      name: workspaceQuery.data.name,
      myRole: workspaceQuery.data.myRole,
    },
  };
}
