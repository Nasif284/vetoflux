import { useMutation, useQueryClient } from "@tanstack/react-query";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import type { IChangeMemberRoleInput } from "../interfaces/members.interfaces.ts";
import { membersQueryKeys } from "./query-keys.ts";
import { useMembersService } from "./use-members-service.ts";

export function useChangeMemberRole(workspaceId: string) {
  const queryClient = useQueryClient();
  const membersService = useMembersService();

  return useMutation({
    mutationFn: (input: IChangeMemberRoleInput) =>
      membersService.changeMemberRole(workspaceId, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: membersQueryKeys.membersAll(workspaceId),
      });
    },
    onError: async (error) => {
      const classified = classifyError(error);
      if (classified.kind !== "api") {
        return;
      }
      if (classified.error.status === 403) {
        await queryClient.invalidateQueries({
          queryKey: workspacesQueryKeys.scope(workspaceId),
        });
        await queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me });
        return;
      }
      if (
        classified.error.code === "VF_VERSION_CONFLICT" ||
        classified.error.status === 404
      ) {
        await queryClient.invalidateQueries({
          queryKey: membersQueryKeys.membersAll(workspaceId),
        });
      }
    },
  });
}
