import { describe, expect, it } from "vitest";
import {
  aConfigSnapshot,
  aSnapshotAgent,
  aSnapshotGrant,
  aSnapshotKey,
  SNAPSHOT_AGENT_ID,
  SNAPSHOT_UPSTREAM_ID,
} from "../../../../../test/builders/config-snapshot.builder.ts";
import type { ISnapshotKey } from "../value-objects/config-snapshot.value-object.ts";
import { BundleContentRules } from "./bundle-content-rules.ts";

const NOW = new Date("2026-12-24T10:00:00Z");
const LATER = new Date(NOW.getTime() + 1);
const EARLIER = new Date(NOW.getTime() - 1);
const OTHER_AGENT = "0193a5e0-7b1c-7d2e-8f3a-0000000000a2";
const OTHER_UPSTREAM = "0193a5e0-7b1c-7d2e-8f3a-0000000000b2";

const rules = new BundleContentRules();

describe("BundleContentRules", () => {
  const inactive: [string, ISnapshotKey][] = [
    ["a revoked key", aSnapshotKey(1, { revokedAt: EARLIER })],
    [
      "a revoked key that has not expired yet",
      aSnapshotKey(1, { revokedAt: NOW, expiresAt: LATER }),
    ],
    ["a key revoked in the future by a wrong clock", aSnapshotKey(1, { revokedAt: LATER })],
    ["an expired key", aSnapshotKey(1, { expiresAt: EARLIER })],
    ["a key expiring at this moment", aSnapshotKey(1, { expiresAt: NOW })],
    ["a key of an archived agent", aSnapshotKey(1, { agentArchived: true })],
    ["a key whose agent is not in the snapshot", aSnapshotKey(1, { agentId: OTHER_AGENT })],
  ];

  it.each(inactive)("leaves out %s and lists it for deletion", (_name, key) => {
    const selected = rules.select(aConfigSnapshot({ keys: [key] }), NOW);

    expect(selected.agents[0]?.keys).toEqual([]);
    expect(selected.activeKeys).toEqual([]);
    expect(selected.inactiveKeyHashes).toEqual([key.keyHash]);
  });

  it.each([
    ["without an expiry", null],
    ["that expires later", LATER],
  ])("keeps a key %s", (_name, expiresAt) => {
    const key = aSnapshotKey(1, { expiresAt });

    const selected = rules.select(aConfigSnapshot({ keys: [key] }), NOW);

    expect(selected.agents[0]?.keys).toEqual([{ keyHash: key.keyHash, mode: "live", expiresAt }]);
    expect(selected.activeKeys).toEqual([{ keyHash: key.keyHash, agentId: SNAPSHOT_AGENT_ID }]);
    expect(selected.inactiveKeyHashes).toEqual([]);
  });

  it("keeps a paused agent and its keys, so the gateway can answer that it is paused", () => {
    const snapshot = aConfigSnapshot({ agents: [aSnapshotAgent({ status: "paused" })] });

    const selected = rules.select(snapshot, NOW);

    expect(selected.agents).toMatchObject([{ status: "paused" }]);
    expect(selected.activeKeys).toHaveLength(1);
  });

  it("gives each agent only its own keys", () => {
    const snapshot = aConfigSnapshot({
      agents: [aSnapshotAgent(), aSnapshotAgent({ id: OTHER_AGENT })],
      keys: [aSnapshotKey(1), aSnapshotKey(2, { agentId: OTHER_AGENT })],
    });

    const selected = rules.select(snapshot, NOW);

    expect(selected.agents.map((agent) => agent.keys.map((key) => key.keyHash[0]))).toEqual([
      [1],
      [2],
    ]);
  });

  it("drops a grant to an upstream that is not in the snapshot", () => {
    const kept = aSnapshotGrant();
    const snapshot = aConfigSnapshot({
      agents: [aSnapshotAgent({ grants: [aSnapshotGrant({ upstreamId: OTHER_UPSTREAM }), kept] })],
    });

    const selected = rules.select(snapshot, NOW);

    expect(selected.agents[0]?.grants).toEqual([kept]);
    expect(kept.upstreamId).toBe(SNAPSHOT_UPSTREAM_ID);
  });
});
