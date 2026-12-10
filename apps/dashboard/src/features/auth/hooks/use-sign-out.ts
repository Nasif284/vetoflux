import { useMutation } from "@tanstack/react-query";
import { useSessionRuntime } from "../session/session-context.tsx";

export function useSignOut() {
  const runtime = useSessionRuntime();

  return useMutation({
    mutationFn: () => runtime.signOut(),
  });
}
