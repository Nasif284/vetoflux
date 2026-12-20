import { useMemo } from "react";
import { useHttpClient } from "../../auth/index.ts";
import {
  createWorkspacesService,
  type WorkspacesService,
} from "../services/workspaces.service.ts";

export function useWorkspacesService(): WorkspacesService {
  const http = useHttpClient();
  return useMemo(() => createWorkspacesService(http), [http]);
}
