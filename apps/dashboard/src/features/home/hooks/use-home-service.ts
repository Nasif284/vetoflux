import { useMemo } from "react";
import { useHttpClient } from "../../auth/index.ts";
import { createHomeService, type HomeService } from "../services/home.service.ts";

export function useHomeService(): HomeService {
  const http = useHttpClient();
  return useMemo(() => createHomeService(http), [http]);
}
