import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  ICreateWorkspaceInput,
  IWorkspaceDetail,
} from "../interfaces/workspaces.interfaces.ts";
import { workspacesQueryKeys } from "./query-keys.ts";
import { useWorkspacesService } from "./use-workspaces-service.ts";

export interface ICreateWorkspaceMutationVariables {
  readonly input: ICreateWorkspaceInput;
  readonly idempotencyKey: string;
}

export function useCreateWorkspace(onCreated: (workspace: IWorkspaceDetail) => void) {
  const queryClient = useQueryClient();
  const workspacesService = useWorkspacesService();

  return useMutation({
    mutationFn: ({ input, idempotencyKey }: ICreateWorkspaceMutationVariables) =>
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
