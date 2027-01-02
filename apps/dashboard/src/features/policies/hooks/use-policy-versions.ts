import { useQuery } from "@tanstack/react-query";
import { policiesQueryKeys } from "./query-keys.ts";
import { usePoliciesService } from "./use-policies-service.ts";

export function usePolicyVersions(workspaceId: string, page: number, limit = 50) {
  const policiesService = usePoliciesService();

  return useQuery({
    queryKey: policiesQueryKeys.versions(workspaceId, page),
    queryFn: ({ signal }) => policiesService.listVersions(workspaceId, page, limit, signal),
  });
}
