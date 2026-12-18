import { createContext, useContext } from "react";
import type { CurrentWorkspace } from "../interfaces/workspaces.interfaces.ts";

export const CurrentWorkspaceContext = createContext<CurrentWorkspace | null>(null);

export function useCurrentWorkspace(): CurrentWorkspace {
  const workspace = useContext(CurrentWorkspaceContext);
  if (workspace === null) {
    throw new Error("useCurrentWorkspace must be used within WorkspaceLayout");
  }
  return workspace;
}
