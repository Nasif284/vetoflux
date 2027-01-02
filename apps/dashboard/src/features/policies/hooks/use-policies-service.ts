import { useMemo } from "react";
import { useHttpClient } from "../../auth/index.ts";
import { createPoliciesService, type PoliciesService } from "../services/policies.service.ts";

export function usePoliciesService(): PoliciesService {
  const http = useHttpClient();
  return useMemo(() => createPoliciesService(http), [http]);
}
