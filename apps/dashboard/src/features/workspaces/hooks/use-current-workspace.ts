import { createContext, useContext } from "react";
import type { ICurrentWorkspace } from "../interfaces/workspaces.interfaces.ts";

export const CurrentWorkspaceContext = createContext<ICurrentWorkspace | null>(null);

export function useCurrentWorkspace(): ICurrentWorkspace {
  const workspace = useContext(CurrentWorkspaceContext);
  if (workspace === null) {
    throw new Error("useCurrentWorkspace must be used within WorkspaceLayout");
  }
  return workspace;
}
