import { useCallback } from "react";
import { useStore } from "zustand";
import type { SessionState } from "../interfaces/auth.interfaces.ts";
import { useSessionRuntime } from "../session/session-context.tsx";

export interface IUseSessionResult {
  readonly state: SessionState;
  readonly boot: () => Promise<void>;
}

export function useSession(): IUseSessionResult {
  const runtime = useSessionRuntime();
  const state = useStore(runtime.store, (s) => s.state);
  const boot = useCallback(() => runtime.boot(), [runtime]);

  return {
    state,
    boot,
  };
}
