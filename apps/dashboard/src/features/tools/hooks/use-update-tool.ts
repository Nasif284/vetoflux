import { useMutation } from "@tanstack/react-query";
import type { UpdateToolInput } from "../interfaces/tools.interfaces.ts";
import { useRefreshTool } from "./use-refresh-tool.ts";
import { useToolsService } from "./use-tools-service.ts";

export function useUpdateTool(workspaceId: string, toolId: string) {
  const toolsService = useToolsService();
  const { refreshTool, refreshAfterFailure } = useRefreshTool(workspaceId, toolId);

  return useMutation({
    mutationFn: (input: UpdateToolInput) => toolsService.updateTool(workspaceId, toolId, input),
    onSuccess: refreshTool,
    onError: refreshAfterFailure,
  });
}
