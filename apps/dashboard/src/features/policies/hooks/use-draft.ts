import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { policiesQueryKeys } from "./query-keys.ts";
import { usePoliciesService } from "./use-policies-service.ts";

export function useDraft(workspaceId: string) {
  const policiesService = usePoliciesService();

  return useQuery({
    queryKey: policiesQueryKeys.draft(workspaceId),
    queryFn: ({ signal }) => policiesService.getDraft(workspaceId, signal),
    retry: retryUnlessClientError,
  });
}
