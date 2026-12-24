import type { FingerprintHashes } from "../value-objects/fingerprint-hashes.value-object.ts";
import type { ToolDefinition } from "../value-objects/tool-definition.value-object.ts";
import type { ToolId } from "../value-objects/tool-id.value-object.ts";

export interface StoredToolState {
  toolId: ToolId;
  name: string;
  current: FingerprintHashes;
  approved: FingerprintHashes | null;
  isArchived: boolean;
}

export interface ListedToolState {
  definition: ToolDefinition;
  hashes: FingerprintHashes;
}

export type ToolSyncStep =
  | { kind: "added"; listed: ListedToolState }
  | {
      kind: "changed" | "reverted" | "restored" | "unchanged";
      stored: StoredToolState;
      listed: ListedToolState;
    }
  | { kind: "removed"; stored: StoredToolState };

function stepForListed(stored: StoredToolState | undefined, listed: ListedToolState): ToolSyncStep {
  if (stored === undefined) {
    return { kind: "added", listed };
  }
  if (stored.isArchived) {
    return { kind: "restored", stored, listed };
  }
  if (listed.hashes.equals(stored.current)) {
    return { kind: "unchanged", stored, listed };
  }
  if (stored.approved !== null && listed.hashes.equals(stored.approved)) {
    return { kind: "reverted", stored, listed };
  }
  return { kind: "changed", stored, listed };
}

/** Compares the stored tools of one upstream with the list it serves now. */
export const ToolSyncPlan = {
  create(
    stored: readonly StoredToolState[],
    listed: readonly ListedToolState[],
  ): readonly ToolSyncStep[] {
    const storedByName = new Map(stored.map((tool) => [tool.name, tool]));
    const listedNames = new Set(listed.map((tool) => tool.definition.name.value));
    const steps = listed.map((tool) =>
      stepForListed(storedByName.get(tool.definition.name.value), tool),
    );
    const removed = stored
      .filter((tool) => !tool.isArchived && !listedNames.has(tool.name))
      .map((tool): ToolSyncStep => ({ kind: "removed", stored: tool }));
    return [...steps, ...removed];
  },
} as const;
