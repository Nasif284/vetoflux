import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { membersQueryKeys } from "./query-keys.ts";
import { useMembersService } from "./use-members-service.ts";

export function useMemberNames(workspaceId: string) {
  const membersService = useMembersService();

  return useQuery({
    queryKey: membersQueryKeys.memberNames(workspaceId),
    queryFn: ({ signal }) => membersService.listMemberNames(workspaceId, signal),
    retry: retryUnlessClientError,
  });
}
