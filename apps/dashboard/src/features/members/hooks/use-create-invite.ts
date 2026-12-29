import { useMutation, useQueryClient } from "@tanstack/react-query";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import type { ICreateMemberInviteInput } from "../interfaces/members.interfaces.ts";
import { membersQueryKeys } from "./query-keys.ts";
import { useMembersService } from "./use-members-service.ts";

export function useCreateInvite(workspaceId: string) {
  const queryClient = useQueryClient();
  const membersService = useMembersService();

  return useMutation({
    mutationFn: (input: ICreateMemberInviteInput) =>
      membersService.createInvite(workspaceId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: membersQueryKeys.invitesAll(workspaceId),
      });
    },
    onError: (error) => {
      const classified = classifyError(error);
      if (
        classified.kind === "api" &&
        (classified.error.status === 403 || classified.error.code === "VF_FORBIDDEN")
      ) {
        void queryClient.invalidateQueries({
          queryKey: workspacesQueryKeys.scope(workspaceId),
        });
        void queryClient.invalidateQueries({
          queryKey: workspacesQueryKeys.me,
        });
      }
    },
  });
}
