import { useMutation } from "@tanstack/react-query";
import { useRefreshTool } from "./use-refresh-tool.ts";
import { useToolsService } from "./use-tools-service.ts";

/** Call it with the fingerprint id of the definition that is on screen. */
export function useRejectDefinition(workspaceId: string, toolId: string) {
  const toolsService = useToolsService();
  const { refreshTool, refreshAfterFailure } = useRefreshTool(workspaceId, toolId);

  return useMutation({
    mutationFn: (fingerprintId: string) => toolsService.reject(workspaceId, toolId, fingerprintId),
    onSuccess: refreshTool,
    onError: refreshAfterFailure,
  });
}
