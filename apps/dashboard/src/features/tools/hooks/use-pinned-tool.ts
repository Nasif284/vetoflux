import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { IToolDetail } from "../interfaces/tools.interfaces.ts";
import { toolsQueryKeys } from "./query-keys.ts";

export interface IPinnedTool {
  /** What the reviewer reads: it never changes to another definition by itself. */
  readonly shown: IToolDetail;
  /** The server serves another definition by now. */
  readonly isReplaced: boolean;
  /** Only for a click of the reviewer: new text never comes with Approve on by itself. */
  readonly showLatest: () => void;
  /** The newest definition that was loaded, also when this render does not have it yet. */
  readonly readLatestId: () => string;
}

/** Security: keeps the definition on screen, and its id, while the page loads newer data. */
export function usePinnedTool(workspaceId: string, latest: IToolDetail): IPinnedTool {
  const queryClient = useQueryClient();
  const [pinned, setPinned] = useState(latest);
  const isReplaced = pinned.currentFingerprintId !== latest.currentFingerprintId;
  if (pinned !== latest && !isReplaced) {
    setPinned(latest);
  }

  function readLatestId(): string {
    const loaded = queryClient.getQueryData<IToolDetail>(
      toolsQueryKeys.tool(workspaceId, latest.id),
    );
    return (loaded ?? latest).currentFingerprintId;
  }

  return {
    shown: isReplaced ? pinned : latest,
    isReplaced,
    showLatest: () => {
      setPinned(latest);
    },
    readLatestId,
  };
}
