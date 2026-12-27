import { useMemo } from "react";
import { useHttpClient } from "../../auth/index.ts";
import { createToolsService, type ToolsService } from "../services/tools.service.ts";

export function useToolsService(): ToolsService {
  const http = useHttpClient();
  return useMemo(() => createToolsService(http), [http]);
}
