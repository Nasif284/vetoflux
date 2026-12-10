import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createSessionRuntime, type SessionRuntime } from "./session-runtime.ts";

const SessionRuntimeContext = createContext<SessionRuntime | null>(null);

export interface SessionProviderProps {
  readonly apiBaseUrl: string;
  readonly children: ReactNode;
}

export function SessionProvider({ apiBaseUrl, children }: SessionProviderProps) {
  const queryClient = useQueryClient();
  const [runtime] = useState(() => createSessionRuntime({ apiBaseUrl, queryClient }));

  useEffect(() => {
    return () => {
      runtime.dispose();
    };
  }, [runtime]);

  return (
    <SessionRuntimeContext.Provider value={runtime}>{children}</SessionRuntimeContext.Provider>
  );
}

export function useSessionRuntime(): SessionRuntime {
  const runtime = useContext(SessionRuntimeContext);
  if (runtime === null) {
    throw new Error("useSessionRuntime must be used inside SessionProvider");
  }
  return runtime;
}
