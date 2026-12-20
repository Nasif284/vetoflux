import { useQuery } from "@tanstack/react-query";
import { workspacesQueryKeys } from "./query-keys.ts";
import { useWorkspacesService } from "./use-workspaces-service.ts";

export function useMe() {
  const workspacesService = useWorkspacesService();

  return useQuery({
    queryKey: workspacesQueryKeys.me,
    queryFn: ({ signal }) => workspacesService.fetchMe(signal),
    staleTime: 30_000,
  });
}
