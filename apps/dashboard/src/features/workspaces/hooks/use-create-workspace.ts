import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  CreateWorkspaceInput,
  MeSummary,
  WorkspaceDetail,
} from "../interfaces/workspaces.interfaces.ts";
import { workspacesQueryKeys } from "./query-keys.ts";
import { useWorkspacesService } from "./use-workspaces-service.ts";

export interface CreateWorkspaceMutationVariables {
  readonly input: CreateWorkspaceInput;
  readonly idempotencyKey: string;
}

export function useCreateWorkspace(onCreated: (workspace: WorkspaceDetail) => void) {
  const queryClient = useQueryClient();
  const workspacesService = useWorkspacesService();

  return useMutation({
    mutationFn: ({ input, idempotencyKey }: CreateWorkspaceMutationVariables) =>
      workspacesService.createWorkspace(input, idempotencyKey),
    onSuccess: async (workspace) => {
      const previousMe = queryClient.getQueryData<MeSummary>(workspacesQueryKeys.me);
      for (const existing of previousMe?.workspaces ?? []) {
        if (existing.id !== workspace.id) {
          const scopeKey = workspacesQueryKeys.scope(existing.id);
          await queryClient.cancelQueries({ queryKey: scopeKey });
          queryClient.removeQueries({ queryKey: scopeKey });
        }
      }
      await queryClient.refetchQueries({ queryKey: workspacesQueryKeys.me });
      onCreated(workspace);
    },
  });
}
