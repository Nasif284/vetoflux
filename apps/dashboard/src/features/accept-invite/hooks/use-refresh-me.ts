import { useQueryClient } from "@tanstack/react-query";
import {
  type IMeSummary,
  useWorkspacesService,
  workspacesQueryKeys,
} from "../../workspaces/index.ts";

export function useRefreshMe() {
  const queryClient = useQueryClient();
  const workspacesService = useWorkspacesService();

  return async function refreshMe(): Promise<IMeSummary | null> {
    try {
      const freshMe = await workspacesService.fetchMe();
      queryClient.setQueryData(workspacesQueryKeys.me, freshMe);
      return freshMe;
    } catch {
      return null;
    }
  };
}
