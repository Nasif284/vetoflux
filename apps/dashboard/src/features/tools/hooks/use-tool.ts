import { skipToken, useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { toolsQueryKeys } from "./query-keys.ts";
import { useToolsService } from "./use-tools-service.ts";

/** `toolId` is null when the URL holds no valid id: then nothing is requested. */
export function useTool(workspaceId: string, toolId: string | null) {
  const toolsService = useToolsService();

  return useQuery({
    queryKey: toolsQueryKeys.tool(workspaceId, toolId),
    queryFn:
      toolId === null
        ? skipToken
        : ({ signal }) => toolsService.getTool(workspaceId, toolId, signal),
    retry: retryUnlessClientError,
    // Security: sharing would copy the answer key by key and lose a field named `__proto__`.
    structuralSharing: false,
    // Not kept after the page closes: a reopened tool must not start with an old definition.
    gcTime: 0,
  });
}
