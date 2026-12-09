import type { WorkspaceResponse } from "./workspace.response.ts";

// One page of `GET /workspaces`. Pass `next_cursor` back as `?cursor=`; null on the last page.
export interface WorkspacePageResponse {
  items: WorkspaceResponse[];
  next_cursor: string | null;
}
