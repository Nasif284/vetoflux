import { ConfigPublicationReasons } from "../../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { ToolFingerprint } from "../../../domain/entities/tool-fingerprint.entity.ts";
import { Tool } from "../../../domain/entities/tool.entity.ts";
import type { Upstream } from "../../../domain/entities/upstream.entity.ts";
import { ToolChangeDetectors } from "../../../domain/enums/tool-change-detector.enum.ts";
import {
  ToolChangeTypes,
  type ToolChangeType,
} from "../../../domain/enums/tool-change-type.enum.ts";
import { ToolStatuses } from "../../../domain/enums/tool-status.enum.ts";
import { ToolSyncPlan, type ListedToolState } from "../../../domain/services/tool-sync-plan.ts";
import type { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import { ToolFingerprintId } from "../../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import { ToolLabels } from "../../../domain/value-objects/tool-labels.value-object.ts";
import type { ToolWithHashes } from "../../ports/repositories/tool.repository.port.ts";
import type { IdGenerator } from "../../ports/services/id-generator.port.ts";
import type { ToolsTransactionRepositories } from "../../ports/services/tools-transaction.port.ts";

export interface ToolSyncContext {
  workspaceId: WorkspaceId;
  upstream: Upstream;
  listed: readonly ListedToolState[];
  ids: IdGenerator;
  now: Date;
}

export interface ToolSyncCounts {
  added: number;
  changed: number;
  removed: number;
  restored: number;
  unchanged: number;
  held: number;
}

interface SyncedChange {
  tool: Tool;
  changeType: ToolChangeType;
  oldHashes: FingerprintHashes | null;
  newHashes: FingerprintHashes | null;
}

function newFingerprint(
  toolId: ToolId,
  { definition, hashes }: ListedToolState,
  { ids, now }: ToolSyncContext,
): ToolFingerprint {
  const id = ToolFingerprintId.create(ids.newId());
  return ToolFingerprint.record({ id, toolId, hashes, definition, now });
}

async function addTool(
  repositories: ToolsTransactionRepositories,
  listed: ListedToolState,
  context: ToolSyncContext,
): Promise<SyncedChange> {
  const { workspaceId, upstream, ids, now } = context;
  const id = ToolId.create(ids.newId());
  const fingerprint = newFingerprint(id, listed, context);
  const labels = ToolLabels.conservativeDefault();
  const tool = Tool.discover({ id, upstreamId: upstream.id, fingerprint, labels, now });
  await repositories.tools.insert(workspaceId, tool);
  await repositories.fingerprints.insert(workspaceId, fingerprint);
  return {
    tool,
    changeType: ToolChangeTypes.DISCOVERED,
    oldHashes: null,
    newHashes: listed.hashes,
  };
}

/** Moves a stored tool to the listed definition, reusing its fingerprint if it was served before. */
async function observeTool(
  repositories: ToolsTransactionRepositories,
  stored: ToolWithHashes,
  listed: ListedToolState,
  context: ToolSyncContext,
): Promise<SyncedChange> {
  const { workspaceId, now } = context;
  const { tool } = stored;
  const changeType = tool.isArchived()
    ? ToolChangeTypes.DISCOVERED
    : ToolChangeTypes.DEFINITION_CHANGED;
  let fingerprint = await repositories.fingerprints.findByHashes(
    workspaceId,
    tool.id,
    listed.hashes,
  );
  if (fingerprint === null) {
    fingerprint = newFingerprint(tool.id, listed, context);
    await repositories.fingerprints.insert(workspaceId, fingerprint);
  }
  tool.restoreListing(now);
  tool.observe(fingerprint, now);
  await repositories.tools.update(workspaceId, tool);
  return { tool, changeType, oldHashes: stored.current, newHashes: listed.hashes };
}

async function removeTool(
  repositories: ToolsTransactionRepositories,
  { tool, current }: ToolWithHashes,
  { workspaceId, now }: ToolSyncContext,
): Promise<SyncedChange> {
  tool.archive(now);
  await repositories.tools.update(workspaceId, tool);
  return { tool, changeType: ToolChangeTypes.REMOVED, oldHashes: current, newHashes: null };
}

async function publishChanges(
  repositories: ToolsTransactionRepositories,
  changes: readonly SyncedChange[],
  { workspaceId, upstream, now }: ToolSyncContext,
): Promise<void> {
  if (changes.length === 0) {
    return;
  }
  const configVersion = await repositories.configPublications.request(
    ConfigPublicationReasons.TOOL_CHANGED,
  );
  for (const { tool, changeType, oldHashes, newHashes } of changes) {
    await repositories.toolChanges.record({
      workspaceId,
      changeType,
      toolId: tool.id,
      toolName: tool.name.value,
      upstreamId: upstream.id,
      upstreamNameAtEvent: upstream.name.value,
      oldHashes,
      newHashes,
      detectedBy: ToolChangeDetectors.SYNC_JOB,
      actorUserId: null,
      toolHeld: tool.status === ToolStatuses.HELD,
      occurredAt: now,
      configVersion,
    });
  }
}

/** Saves one listing of an upstream; call it with the upstream row locked. */
export async function applyToolSync(
  repositories: ToolsTransactionRepositories,
  context: ToolSyncContext,
): Promise<ToolSyncCounts> {
  const { workspaceId, upstream, listed, now } = context;
  const stored = await repositories.tools.listForUpstreamForUpdate(workspaceId, upstream.id);
  const storedById = new Map(stored.map((entry) => [entry.tool.id.value, entry]));
  const plan = ToolSyncPlan.create(
    stored.map(({ tool, current, approved }) => ({
      toolId: tool.id,
      name: tool.name.value,
      current,
      approved,
      isArchived: tool.isArchived(),
    })),
    listed,
  );

  const counts = { added: 0, changed: 0, removed: 0, restored: 0, unchanged: 0, held: 0 };
  const changes: SyncedChange[] = [];
  const unchangedIds: ToolId[] = [];
  for (const step of plan) {
    if (step.kind === "added") {
      const change = await addTool(repositories, step.listed, context);
      counts.added += 1;
      counts.held += 1;
      changes.push(change);
      continue;
    }
    const entry = storedById.get(step.stored.toolId.value);
    if (entry === undefined) {
      throw new Error("The sync plan names a tool that is not stored.");
    }
    if (step.kind === "removed") {
      changes.push(await removeTool(repositories, entry, context));
      counts.removed += 1;
      continue;
    }
    if (step.kind === "unchanged") {
      unchangedIds.push(entry.tool.id);
    } else {
      changes.push(await observeTool(repositories, entry, step.listed, context));
    }
    counts[step.kind === "reverted" ? "changed" : step.kind] += 1;
    if (entry.tool.status === ToolStatuses.HELD) {
      counts.held += 1;
    }
  }

  if (unchangedIds.length > 0) {
    await repositories.tools.markSeen(workspaceId, unchangedIds, now);
  }
  await repositories.upstreams.markSyncResult(workspaceId, upstream.id, {
    outcome: "synced",
    syncedAt: now,
  });
  // The publication locks the workspace row, so it comes after every other lock.
  await publishChanges(repositories, changes, context);
  return counts;
}
