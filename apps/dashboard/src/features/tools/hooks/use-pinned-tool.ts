import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ToolDetail } from "../interfaces/tools.interfaces.ts";
import { toolsQueryKeys } from "./query-keys.ts";

export interface PinnedTool {
  /** What the reviewer reads: it never changes to another definition by itself. */
  readonly shown: ToolDetail;
  /** The server serves another definition by now. */
  readonly isReplaced: boolean;
  readonly showLatest: () => void;
  /** The newest definition that was loaded, also when this render does not have it yet. */
  readonly readLatestId: () => string;
}

/** Security: keeps the definition on screen, and its id, while the page loads newer data. */
export function usePinnedTool(workspaceId: string, latest: ToolDetail): PinnedTool {
  const queryClient = useQueryClient();
  const [pinned, setPinned] = useState(latest);
  // Security: the one definition that was asked for, so that a later one does not come with it.
  const [requestedId, setRequestedId] = useState<string | null>(null);
  const isReplaced =
    pinned.currentFingerprintId !== latest.currentFingerprintId &&
    latest.currentFingerprintId !== requestedId;
  if (pinned !== latest && !isReplaced) {
    setPinned(latest);
  }

  function readLatestId(): string {
    const loaded = queryClient.getQueryData<ToolDetail>(
      toolsQueryKeys.tool(workspaceId, latest.id),
    );
    return (loaded ?? latest).currentFingerprintId;
  }

  return {
    shown: isReplaced ? pinned : latest,
    isReplaced,
    showLatest: () => {
      setRequestedId(readLatestId());
    },
    readLatestId,
  };
}
