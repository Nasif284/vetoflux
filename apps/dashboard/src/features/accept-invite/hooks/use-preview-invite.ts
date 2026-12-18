import { useMutation } from "@tanstack/react-query";
import { useAcceptInviteService } from "./use-accept-invite-service.ts";

export function usePreviewInvite() {
  const service = useAcceptInviteService();

  const mutation = useMutation({
    gcTime: 0,
    mutationFn: (token: string) => service.previewInvite(token),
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
