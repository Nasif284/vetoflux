import { useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { useReadAgent } from "./use-read-agent.ts";

/** Before a grant form opens: Save replaces the whole grant, so the form can't start from old data. */
export function useLoadCurrentGrants(workspaceId: string, agentId: string) {
  const loadGrants = useMutation({ mutationFn: useReadAgent(workspaceId, agentId) });
  const { isPending, reset } = loadGrants;

  // Another click can open a dialog, such as a new key, and the form must not open over it.
  useEffect(() => {
    if (!isPending) {
      return;
    }
    const dropLoad = ({ target }: MouseEvent) => {
      if (target instanceof Element && target.closest("button, a") !== null) {
        reset();
      }
    };
    document.addEventListener("click", dropLoad, { capture: true });
    return () => {
      document.removeEventListener("click", dropLoad, { capture: true });
    };
  }, [isPending, reset]);

  return loadGrants;
}
