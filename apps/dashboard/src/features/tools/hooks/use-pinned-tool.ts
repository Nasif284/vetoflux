import { useState } from "react";
import type { ToolDetail } from "../interfaces/tools.interfaces.ts";

export interface PinnedTool {
  /** What the reviewer reads: it never changes to another definition by itself. */
  readonly shown: ToolDetail;
  /** The server serves another definition by now. */
  readonly isReplaced: boolean;
  readonly showLatest: () => void;
}

/** Security: keeps the definition on screen, and its id, while the page loads newer data. */
export function usePinnedTool(latest: ToolDetail): PinnedTool {
  const [pinned, setPinned] = useState(latest);
  // An id, because the newer data can arrive a moment after the reviewer asked for it.
  const [releasedId, setReleasedId] = useState<string | null>(null);
  const isNewDefinition = pinned.currentFingerprintId !== latest.currentFingerprintId;
  const isReplaced = isNewDefinition && pinned.currentFingerprintId !== releasedId;
  if (pinned !== latest && !isReplaced) {
    setPinned(latest);
    if (isNewDefinition) {
      setReleasedId(null);
    }
  }

  return {
    shown: isReplaced ? pinned : latest,
    isReplaced,
    showLatest: () => {
      setReleasedId(pinned.currentFingerprintId);
    },
  };
}
