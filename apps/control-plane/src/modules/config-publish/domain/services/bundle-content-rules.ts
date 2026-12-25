import type { BundleAgent } from "../value-objects/bundle-content.value-object.ts";
import type { ConfigSnapshot, SnapshotKey } from "../value-objects/config-snapshot.value-object.ts";
import { groupBy } from "./group-by.ts";

export interface KeyIndexEntry {
  keyHash: Uint8Array;
  agentId: string;
}

export interface SelectedContent {
  agents: readonly BundleAgent[];
  activeKeys: readonly KeyIndexEntry[];
  inactiveKeyHashes: readonly Uint8Array[];
}

/** Decides which agents, grants and keys a gateway may see. */
export class BundleContentRules {
  select(snapshot: ConfigSnapshot, now: Date): SelectedContent {
    const agentIds = new Set(snapshot.agents.map((agent) => agent.id));
    const upstreamIds = new Set(snapshot.upstreams.map((upstream) => upstream.id));
    // Security: a key whose agent is missing counts as inactive, so its index entry is deleted.
    const isActive = (key: SnapshotKey): boolean => agentIds.has(key.agentId) && isUsable(key, now);
    const active = snapshot.keys.filter(isActive);
    const keysByAgent = groupBy(active, (key) => key.agentId);
    return {
      agents: snapshot.agents.map((agent) => ({
        ...agent,
        grants: agent.grants.filter((grant) => upstreamIds.has(grant.upstreamId)),
        keys: (keysByAgent.get(agent.id) ?? []).map(({ keyHash, mode, expiresAt }) => ({
          keyHash,
          mode,
          expiresAt,
        })),
      })),
      activeKeys: active.map(({ keyHash, agentId }) => ({ keyHash, agentId })),
      inactiveKeyHashes: snapshot.keys.filter((key) => !isActive(key)).map((key) => key.keyHash),
    };
  }
}

function isUsable(key: SnapshotKey, now: Date): boolean {
  return (
    !key.agentArchived &&
    key.revokedAt === null &&
    (key.expiresAt === null || key.expiresAt.getTime() > now.getTime())
  );
}
