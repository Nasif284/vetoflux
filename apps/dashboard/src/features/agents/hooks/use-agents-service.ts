import { useMemo } from "react";
import { useHttpClient } from "../../auth/index.ts";
import { type AgentsService, createAgentsService } from "../services/agents.service.ts";

export function useAgentsService(): AgentsService {
  const http = useHttpClient();
  return useMemo(() => createAgentsService(http), [http]);
}
