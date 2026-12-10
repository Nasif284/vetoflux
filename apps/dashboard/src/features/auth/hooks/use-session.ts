import { useSyncExternalStore } from "react";
import type { SessionState } from "../interfaces/auth.interfaces.ts";
import { useSessionRuntime } from "../session/session-context.tsx";

export interface UseSessionResult {
  readonly state: SessionState;
  readonly boot: () => Promise<void>;
}

export function useSession(): UseSessionResult {
  const runtime = useSessionRuntime();
  const state = useSyncExternalStore(
    (listener) => runtime.store.subscribe(listener),
    () => runtime.store.getState(),
  );

  return {
    state,
    boot: () => runtime.boot(),
  };
}
