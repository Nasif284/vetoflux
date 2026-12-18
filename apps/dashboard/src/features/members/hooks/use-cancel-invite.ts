import { useMutation, useQueryClient } from "@tanstack/react-query";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import { membersQueryKeys } from "./query-keys.ts";
import { useMembersService } from "./use-members-service.ts";

export function useCancelInvite(workspaceId: string) {
  const queryClient = useQueryClient();
  const membersService = useMembersService();

  return useMutation({
    mutationFn: (inviteId: string) => membersService.cancelInvite(workspaceId, inviteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: membersQueryKeys.invitesAll(workspaceId),
      });
    },
    onError: (error) => {
      const classified = classifyError(error);
      if (classified.kind !== "api") {
        return;
      }
      if (classified.error.status === 403 || classified.error.code === "VF_FORBIDDEN") {
        void queryClient.invalidateQueries({
          queryKey: workspacesQueryKeys.scope(workspaceId),
        });
        void queryClient.invalidateQueries({
          queryKey: workspacesQueryKeys.me,
        });
        return;
      }
      if (classified.error.code === "VF_CONFLICT") {
        void queryClient.invalidateQueries({
          queryKey: membersQueryKeys.invitesAll(workspaceId),
        });
        void queryClient.invalidateQueries({
          queryKey: membersQueryKeys.membersAll(workspaceId),
        });
        return;
      }
      if (classified.error.status === 404 || classified.error.code === "VF_NOT_FOUND") {
        void queryClient.invalidateQueries({
          queryKey: membersQueryKeys.invitesAll(workspaceId),
        });
      }
    },
  });
}
