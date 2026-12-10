import { useMemo } from "react";
import { createAuthService, type AuthService } from "../services/auth.service.ts";
import { useHttpClient } from "./use-http-client.ts";

export function useAuthService(): AuthService {
  const http = useHttpClient();
  return useMemo(() => createAuthService(http), [http]);
}
