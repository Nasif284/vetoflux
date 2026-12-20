import { useQuery } from "@tanstack/react-query";
import { membersQueryKeys } from "./query-keys.ts";
import { useMembersService } from "./use-members-service.ts";

export function useInvites(workspaceId: string, page: number, enabled: boolean) {
  const membersService = useMembersService();

  return useQuery({
    queryKey: membersQueryKeys.invites(workspaceId, page),
    queryFn: ({ signal }) => membersService.listInvites(workspaceId, page, signal),
    enabled,
  });
}
