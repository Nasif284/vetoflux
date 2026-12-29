import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import type { IToolSummary } from "../interfaces/tools.interfaces.ts";
import { toolsQueryKeys } from "./query-keys.ts";
import { useToolsService } from "./use-tools-service.ts";

/** Finds the version on screen and the approved one among the versions of the tool. */
export function useToolReview(workspaceId: string, tool: IToolSummary) {
  const toolsService = useToolsService();
  const { id, currentFingerprintId, approvedFingerprintId } = tool;

  return useQuery({
    queryKey: toolsQueryKeys.review(workspaceId, id, currentFingerprintId, approvedFingerprintId),
    queryFn: ({ signal }) =>
      toolsService.findReview(workspaceId, id, currentFingerprintId, approvedFingerprintId, signal),
    retry: retryUnlessClientError,
    // Security: sharing would copy the answer key by key and lose a field named `__proto__`.
    structuralSharing: false,
  });
}
