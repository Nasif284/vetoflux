import { useCallback } from "react";
import { buildGoogleStartUrl } from "../services/auth.service.ts";
import { useSessionRuntime } from "../session/session-context.tsx";

export function useGoogleSignIn() {
  const { apiBaseUrl } = useSessionRuntime();

  return useCallback(
    (returnTo: string) => {
      window.location.assign(buildGoogleStartUrl(apiBaseUrl, returnTo));
    },
    [apiBaseUrl],
  );
}
