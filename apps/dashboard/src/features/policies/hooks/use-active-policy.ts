import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { policiesQueryKeys } from "./query-keys.ts";
import { usePoliciesService } from "./use-policies-service.ts";

export function useActivePolicy(workspaceId: string) {
  const policiesService = usePoliciesService();

  return useQuery({
    queryKey: policiesQueryKeys.active(workspaceId),
    queryFn: ({ signal }) => policiesService.getActivePolicy(workspaceId, signal),
    retry: retryUnlessClientError,
  });
}
