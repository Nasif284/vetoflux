import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  CreateWorkspaceInput,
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
      const isOtherWorkspaceScope = (query: { readonly queryKey: readonly unknown[] }) =>
        query.queryKey[0] === "w" &&
        typeof query.queryKey[1] === "string" &&
        query.queryKey[1] !== workspace.id;
      await queryClient.cancelQueries({ predicate: isOtherWorkspaceScope });
      queryClient.removeQueries({ predicate: isOtherWorkspaceScope });
      await queryClient.refetchQueries({ queryKey: workspacesQueryKeys.me });
      onCreated(workspace);
    },
  });
}
