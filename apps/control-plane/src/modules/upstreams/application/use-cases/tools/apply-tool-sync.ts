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
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import {
  ToolSyncPlan,
  type IListedToolState,
  type ToolSyncStep,
} from "../../../domain/services/tool-sync-plan.ts";
import type { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import { ToolFingerprintId } from "../../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import { ToolLabels } from "../../../domain/value-objects/tool-labels.value-object.ts";
import type { IToolWithHashes } from "../../ports/repositories/tool.repository.port.ts";
import type { IIdGenerator } from "../../ports/services/id-generator.port.ts";
import type { IToolsTransactionRepositories } from "../../ports/services/tools-transaction.port.ts";

const MAX_STORED_DEFINITIONS = 10_000;
const MAX_LIVE_TOOLS = 5_000;

export interface IToolSyncContext {
  workspaceId: WorkspaceId;
  upstream: Upstream;
  listed: readonly IListedToolState[];
  ids: IIdGenerator;
  now: Date;
}

export interface IToolSyncCounts {
  added: number;
  changed: number;
  removed: number;
  restored: number;
  unchanged: number;
  held: number;
}

interface ISyncedChange {
  tool: Tool;
  changeType: ToolChangeType;
  oldHashes: FingerprintHashes | null;
  newHashes: FingerprintHashes | null;
}

/** What one sync writes, collected first so that each table is written once. */
interface IPendingWrites {
  newTools: Tool[];
  newFingerprints: ToolFingerprint[];
  changedTools: Tool[];
  unchangedIds: ToolId[];
  changes: ISyncedChange[];
}

type StoredFingerprints = ReadonlyMap<string, ToolFingerprint>;

function fingerprintKey(toolId: ToolId, { description, schema }: FingerprintHashes): string {
  const hex = (hash: Uint8Array) => Buffer.from(hash).toString("hex");
  return `${toolId.value}|${hex(description)}|${hex(schema)}`;
}

function newFingerprint(
  toolId: ToolId,
  { definition, hashes }: IListedToolState,
  { ids, now }: IToolSyncContext,
): ToolFingerprint {
  const id = ToolFingerprintId.create(ids.newId());
  return ToolFingerprint.record({ id, toolId, hashes, definition, now });
}

function addTool(
  writes: IPendingWrites,
  listed: IListedToolState,
  context: IToolSyncContext,
): void {
  const { upstream, ids, now } = context;
  const id = ToolId.create(ids.newId());
  const fingerprint = newFingerprint(id, listed, context);
  const labels = ToolLabels.conservativeDefault();
  const tool = Tool.discover({ id, upstreamId: upstream.id, fingerprint, labels, now });
  writes.newTools.push(tool);
  writes.newFingerprints.push(fingerprint);
  writes.changes.push({
    tool,
    changeType: ToolChangeTypes.DISCOVERED,
    oldHashes: null,
    newHashes: listed.hashes,
  });
}

/** Moves a stored tool to the listed definition; one served before keeps its fingerprint. */
function observeTool(
  writes: IPendingWrites,
  { tool, current }: IToolWithHashes,
  listed: IListedToolState,
  served: StoredFingerprints,
  context: IToolSyncContext,
): void {
  const { now } = context;
  const changeType = tool.isArchived()
    ? ToolChangeTypes.DISCOVERED
    : ToolChangeTypes.DEFINITION_CHANGED;
  let fingerprint = served.get(fingerprintKey(tool.id, listed.hashes));
  if (fingerprint === undefined) {
    fingerprint = newFingerprint(tool.id, listed, context);
    writes.newFingerprints.push(fingerprint);
  }
  tool.restoreListing(now);
  tool.observe(fingerprint, now);
  writes.changedTools.push(tool);
  writes.changes.push({ tool, changeType, oldHashes: current, newHashes: listed.hashes });
}

function removeTool(writes: IPendingWrites, { tool, current }: IToolWithHashes, now: Date): void {
  tool.archive(now);
  writes.changedTools.push(tool);
  writes.changes.push({
    tool,
    changeType: ToolChangeTypes.REMOVED,
    oldHashes: current,
    newHashes: null,
  });
}

async function servedBefore(
  repositories: IToolsTransactionRepositories,
  plan: readonly ToolSyncStep[],
  { workspaceId }: IToolSyncContext,
): Promise<StoredFingerprints> {
  const wanted = plan.flatMap((step) =>
    step.kind === "changed" || step.kind === "reverted" || step.kind === "restored"
      ? [{ toolId: step.stored.toolId, hashes: step.listed.hashes }]
      : [],
  );
  const found = await repositories.fingerprints.findByHashes(workspaceId, wanted);
  return new Map(found.map((entry) => [fingerprintKey(entry.toolId, entry.hashes), entry]));
}

async function save(
  repositories: IToolsTransactionRepositories,
  { newTools, newFingerprints, changedTools, unchangedIds }: IPendingWrites,
  { workspaceId, upstream, now }: IToolSyncContext,
): Promise<void> {
  if (newFingerprints.length > 0) {
    const stored = await repositories.fingerprints.countForUpstream(workspaceId, upstream.id);
    // Security: definitions are never deleted, so an upstream must not fill the database with them.
    if (stored + newFingerprints.length > MAX_STORED_DEFINITIONS) {
      throw UpstreamsErrors.tooManyToolDefinitions();
    }
  }
  await repositories.tools.insert(workspaceId, newTools);
  await repositories.fingerprints.insert(workspaceId, newFingerprints);
  await repositories.tools.update(workspaceId, changedTools);
  await repositories.tools.markSeen(workspaceId, unchangedIds, now);
}

async function publishChanges(
  repositories: IToolsTransactionRepositories,
  changes: readonly ISyncedChange[],
  { workspaceId, upstream, now }: IToolSyncContext,
): Promise<void> {
  if (changes.length === 0) {
    return;
  }
  const configVersion = await repositories.configPublications.request(
    ConfigPublicationReasons.TOOL_CHANGED,
  );
  if (changes.some(({ changeType }) => changeType === ToolChangeTypes.DISCOVERED)) {
    // Security: checked under the workspace lock, so bundles stay small enough to publish.
    if ((await repositories.tools.countLive(workspaceId)) > MAX_LIVE_TOOLS) {
      throw UpstreamsErrors.tooManyTools();
    }
  }
  await repositories.toolChanges.record(
    changes.map(({ tool, changeType, oldHashes, newHashes }) => ({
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
      actorIp: null,
      toolHeld: tool.status === ToolStatuses.HELD,
      occurredAt: now,
      configVersion,
    })),
  );
}

/** Saves one listing of an upstream; call it with the upstream row locked. */
export async function applyToolSync(
  repositories: IToolsTransactionRepositories,
  context: IToolSyncContext,
): Promise<IToolSyncCounts> {
  const { workspaceId, upstream, listed, now } = context;
  const stored = await repositories.tools.listForUpstreamForUpdate(
    workspaceId,
    upstream.id,
    listed.map(({ definition }) => definition.name.value),
  );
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
  const served = await servedBefore(repositories, plan, context);

  const counts = { added: 0, changed: 0, removed: 0, restored: 0, unchanged: 0, held: 0 };
  const writes: IPendingWrites = {
    newTools: [],
    newFingerprints: [],
    changedTools: [],
    unchangedIds: [],
    changes: [],
  };
  for (const step of plan) {
    if (step.kind === "added") {
      addTool(writes, step.listed, context);
      counts.added += 1;
      counts.held += 1;
      continue;
    }
    const entry = storedById.get(step.stored.toolId.value);
    if (entry === undefined) {
      throw new Error("The sync plan names a tool that is not stored.");
    }
    if (step.kind === "removed") {
      removeTool(writes, entry, now);
      counts.removed += 1;
      continue;
    }
    if (step.kind === "unchanged") {
      writes.unchangedIds.push(entry.tool.id);
    } else {
      observeTool(writes, entry, step.listed, served, context);
    }
    counts[step.kind === "reverted" ? "changed" : step.kind] += 1;
    if (entry.tool.status === ToolStatuses.HELD) {
      counts.held += 1;
    }
  }

  await save(repositories, writes, context);
  await repositories.upstreams.markSyncResult(workspaceId, upstream.id, {
    outcome: "synced",
    syncedAt: now,
  });
  // The publication locks the workspace row, so it comes after every other lock.
  await publishChanges(repositories, writes.changes, context);
  return counts;
}
