import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createSessionRuntime, type ISessionRuntime } from "./session-runtime.ts";

const SessionRuntimeContext = createContext<ISessionRuntime | null>(null);

export interface ISessionProviderProps {
  readonly apiBaseUrl: string;
  readonly children: ReactNode;
}

export function SessionProvider({ apiBaseUrl, children }: ISessionProviderProps) {
  const queryClient = useQueryClient();
  const [runtime] = useState(() => createSessionRuntime({ apiBaseUrl, queryClient }));

  useEffect(() => {
    return runtime.connect();
  }, [runtime]);

  return (
    <SessionRuntimeContext.Provider value={runtime}>{children}</SessionRuntimeContext.Provider>
  );
}

export function useSessionRuntime(): ISessionRuntime {
  const runtime = useContext(SessionRuntimeContext);
  if (runtime === null) {
    throw new Error("useSessionRuntime must be used inside SessionProvider");
  }
  return runtime;
}
