import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import type { IToolsFilter } from "../interfaces/tools.interfaces.ts";
import { toolsQueryKeys } from "./query-keys.ts";
import { useToolsService } from "./use-tools-service.ts";

export function useToolCount(workspaceId: string, filter: IToolsFilter) {
  const toolsService = useToolsService();

  return useQuery({
    queryKey: toolsQueryKeys.count(workspaceId, filter),
    queryFn: ({ signal }) => toolsService.countTools(workspaceId, filter, signal),
    retry: retryUnlessClientError,
  });
}
