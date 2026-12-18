import { useQuery } from "@tanstack/react-query";
import { workspacesQueryKeys } from "./query-keys.ts";
import { useWorkspacesService } from "./use-workspaces-service.ts";

export function useMyInvites(page = 1, enabled = true) {
  const workspacesService = useWorkspacesService();

  return useQuery({
    queryKey: workspacesQueryKeys.myInvites(page),
    queryFn: ({ signal }) => workspacesService.listMyInvites(page, signal),
    enabled,
  });
}
