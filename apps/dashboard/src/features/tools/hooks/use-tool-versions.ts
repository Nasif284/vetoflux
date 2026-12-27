import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { toolsQueryKeys } from "./query-keys.ts";
import { useToolsService } from "./use-tools-service.ts";

export function useToolVersions(workspaceId: string, toolId: string, page: number) {
  const toolsService = useToolsService();

  return useQuery({
    queryKey: toolsQueryKeys.versions(workspaceId, toolId, page),
    queryFn: ({ signal }) => toolsService.listVersions(workspaceId, toolId, page, signal),
    retry: retryUnlessClientError,
    // Security: sharing would copy the answer key by key and lose a field named `__proto__`.
    structuralSharing: false,
  });
}
