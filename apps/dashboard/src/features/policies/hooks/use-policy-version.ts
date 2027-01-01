import { useQuery } from "@tanstack/react-query";
import { retryUnlessClientError } from "../../../shared/errors/query-retry.ts";
import { policiesQueryKeys } from "./query-keys.ts";
import { usePoliciesService } from "./use-policies-service.ts";

export function usePolicyVersion(workspaceId: string, versionNo: number | null) {
  const policiesService = usePoliciesService();

  return useQuery({
    queryKey: policiesQueryKeys.version(workspaceId, versionNo ?? 0),
    queryFn: ({ signal }) => policiesService.getVersion(workspaceId, versionNo ?? 0, signal),
    enabled: versionNo !== null,
    retry: retryUnlessClientError,
  });
}
