import { useMutation, useQueryClient } from "@tanstack/react-query";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { workspacesQueryKeys } from "./query-keys.ts";
import { useWorkspacesService } from "./use-workspaces-service.ts";

export function useAcceptMyInvite() {
  const queryClient = useQueryClient();
  const workspacesService = useWorkspacesService();

  return useMutation({
    mutationFn: (inviteId: string) => workspacesService.acceptMyInvite(inviteId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.myInvitesAll }),
        queryClient.refetchQueries({ queryKey: workspacesQueryKeys.me }),
      ]);
    },
    onError: (error) => {
      const classified = classifyError(error);
      if (
        classified.kind === "api" &&
        (classified.error.status === 404 ||
          classified.error.status === 410 ||
          classified.error.code === "VF_NOT_FOUND" ||
          classified.error.code === "VF_INVITE_EXPIRED")
      ) {
        void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.myInvitesAll });
      }
    },
  });
}
