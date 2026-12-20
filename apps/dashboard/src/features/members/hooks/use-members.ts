import { useQuery } from "@tanstack/react-query";
import { membersQueryKeys } from "./query-keys.ts";
import { useMembersService } from "./use-members-service.ts";

export function useMembers(workspaceId: string, page: number) {
  const membersService = useMembersService();

  return useQuery({
    queryKey: membersQueryKeys.members(workspaceId, page),
    queryFn: ({ signal }) => membersService.listMembers(workspaceId, page, signal),
  });
}
