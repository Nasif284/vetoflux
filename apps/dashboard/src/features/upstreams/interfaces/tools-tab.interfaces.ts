import type { ReactNode } from "react";

/** What the Tools tab needs to know; `tools` draws it, because `upstreams` can't import `tools`. */
export interface IToolsTabContext {
  readonly upstreamId: string;
  readonly lastSyncedAt: string | null;
  readonly isSyncing: boolean;
  /** Left out when this member can't sync this upstream. */
  readonly onSync?: () => void;
}

export type RenderToolsTab = (context: IToolsTabContext) => ReactNode;
