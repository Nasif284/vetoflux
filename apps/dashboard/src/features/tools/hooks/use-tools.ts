import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import type { IToolsFilter } from "../interfaces/tools.interfaces.ts";
import { toolsQueryKeys } from "./query-keys.ts";
import { useToolsService } from "./use-tools-service.ts";

export function useTools(workspaceId: string, filter: IToolsFilter, page: number) {
  const toolsService = useToolsService();

  return useQuery({
    queryKey: toolsQueryKeys.tools(workspaceId, filter, page),
    queryFn: ({ signal }) => toolsService.listTools(workspaceId, filter, page, signal),
    retry: retryUnlessClientError,
  });
}
