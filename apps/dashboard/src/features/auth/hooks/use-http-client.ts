import { useSessionRuntime } from "../session/session-context.tsx";

export function useHttpClient() {
  return useSessionRuntime().httpClient;
}
