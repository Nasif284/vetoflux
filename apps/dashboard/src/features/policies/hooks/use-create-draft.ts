import { useMutation, useQueryClient } from "@tanstack/react-query";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import { isDraftExistsError, isForbiddenError } from "../messages/policies.messages.ts";
import { policiesQueryKeys } from "./query-keys.ts";
import { usePoliciesService } from "./use-policies-service.ts";

export function useCreateDraft(workspaceId: string) {
  const policiesService = usePoliciesService();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (fromVersionNo?: number) => policiesService.createDraft(workspaceId, fromVersionNo),
    onSuccess: (draft) => {
      queryClient.setQueryData(policiesQueryKeys.draft(workspaceId), draft);
      void queryClient.invalidateQueries({ queryKey: policiesQueryKeys.versionsAll(workspaceId) });
    },
    onError: (error) => {
      if (isDraftExistsError(error)) {
        void queryClient.invalidateQueries({ queryKey: policiesQueryKeys.draft(workspaceId) });
        return;
      }
      if (isForbiddenError(error)) {
        void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me });
        void queryClient.invalidateQueries({
          queryKey: workspacesQueryKeys.workspace(workspaceId),
        });
      }
    },
  });
}
