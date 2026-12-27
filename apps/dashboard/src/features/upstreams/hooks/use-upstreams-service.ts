import { useMemo } from "react";
import { useHttpClient } from "../../auth/index.ts";
import { createUpstreamsService, type UpstreamsService } from "../services/upstreams.service.ts";

export function useUpstreamsService(): UpstreamsService {
  const http = useHttpClient();
  return useMemo(() => createUpstreamsService(http), [http]);
}
