import { useMutation, useQueryClient } from "@tanstack/react-query";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import { useAcceptInviteService } from "./use-accept-invite-service.ts";

export function useAcceptInvite() {
  const queryClient = useQueryClient();
  const service = useAcceptInviteService();

  const mutation = useMutation({
    gcTime: 0,
    mutationFn: (token: string) => service.acceptInvite(token),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me });
    },
    onSettled: () => {
      queueMicrotask(() => {
        queueMicrotask(() => {
          mutation.reset();
        });
      });
    },
  });

  return mutation;
}
