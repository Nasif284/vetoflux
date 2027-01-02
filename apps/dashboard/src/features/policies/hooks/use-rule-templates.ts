import { useQuery } from "@tanstack/react-query";
import type { IRuleTemplate } from "../interfaces/policies.interfaces.ts";
import { policiesQueryKeys } from "./query-keys.ts";
import { usePoliciesService } from "./use-policies-service.ts";

export function useRuleTemplates(category: IRuleTemplate["category"] | null, isEnabled = true) {
  const policiesService = usePoliciesService();

  return useQuery({
    queryKey: policiesQueryKeys.ruleTemplates(category, 1),
    queryFn: ({ signal }) => policiesService.listRuleTemplates(category, 1, 50, signal),
    enabled: isEnabled,
  });
}
