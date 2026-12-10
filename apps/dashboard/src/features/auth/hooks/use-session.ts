import { useCallback, useSyncExternalStore } from "react";
import type { SessionState } from "../interfaces/auth.interfaces.ts";
import { useSessionRuntime } from "../session/session-context.tsx";

export interface UseSessionResult {
  readonly state: SessionState;
  readonly boot: () => Promise<void>;
}

export function useSession(): UseSessionResult {
  const runtime = useSessionRuntime();
  const subscribe = useCallback(
    (listener: () => void) => runtime.store.subscribe(listener),
    [runtime],
  );
  const getSnapshot = useCallback(() => runtime.store.getState(), [runtime]);
  const boot = useCallback(() => runtime.boot(), [runtime]);
  const state = useSyncExternalStore(subscribe, getSnapshot);

  return {
    state,
    boot,
  };
}
