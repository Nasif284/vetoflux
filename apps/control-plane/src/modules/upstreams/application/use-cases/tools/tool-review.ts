import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolFingerprint } from "../../../domain/entities/tool-fingerprint.entity.ts";
import type { Tool } from "../../../domain/entities/tool.entity.ts";
import { ToolChangeDetectors } from "../../../domain/enums/tool-change-detector.enum.ts";
import type { ToolChangeType } from "../../../domain/enums/tool-change-type.enum.ts";
import { ToolStatuses } from "../../../domain/enums/tool-status.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolFingerprintId } from "../../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import type { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import type { IToolsTransactionRepositories } from "../../ports/services/tools-transaction.port.ts";

export interface IToolReview {
  tool: Tool;
  fingerprint: ToolFingerprint;
  upstreamName: string;
  /** The hashes approved before this review, or null if none were. */
  approvedBefore: FingerprintHashes | null;
}

/** Loads and locks a tool and one of its fingerprints, for a person's decision on it. */
export async function loadToolReview(
  repositories: IToolsTransactionRepositories,
  ids: { workspaceId: WorkspaceId; toolId: ToolId; fingerprintId: ToolFingerprintId },
): Promise<IToolReview> {
  const { workspaceId, toolId, fingerprintId } = ids;
  const tool = await repositories.tools.findForUpdate(workspaceId, toolId);
  if (tool === null || tool.isArchived()) {
    throw UpstreamsErrors.toolNotFound();
  }
  const fingerprint = await repositories.fingerprints.findForUpdate(
    workspaceId,
    toolId,
    fingerprintId,
  );
  if (fingerprint === null) {
    throw UpstreamsErrors.fingerprintNotFound();
  }
  const upstream = await repositories.upstreams.findById(workspaceId, tool.upstreamId);
  if (upstream === null) {
    throw UpstreamsErrors.upstreamNotFound();
  }
  const approvedId = tool.approvedFingerprintId;
  const approved =
    approvedId === null
      ? null
      : await repositories.fingerprints.findById(workspaceId, toolId, approvedId);
  return {
    tool,
    fingerprint,
    upstreamName: upstream.name.value,
    approvedBefore: approved?.hashes ?? null,
  };
}

export async function recordToolReview(
  repositories: IToolsTransactionRepositories,
  review: IToolReview,
  decision: {
    workspaceId: WorkspaceId;
    userId: UserId;
    ip: string | null;
    changeType: ToolChangeType;
    now: Date;
    configVersion: bigint;
  },
): Promise<void> {
  const { tool, fingerprint, upstreamName, approvedBefore } = review;
  await repositories.toolChanges.record([
    {
      workspaceId: decision.workspaceId,
      changeType: decision.changeType,
      toolId: tool.id,
      toolName: tool.name.value,
      upstreamId: tool.upstreamId,
      upstreamNameAtEvent: upstreamName,
      oldHashes: approvedBefore,
      newHashes: fingerprint.hashes,
      detectedBy: ToolChangeDetectors.PERSON,
      actorUserId: decision.userId,
      actorIp: decision.ip,
      toolHeld: tool.status === ToolStatuses.HELD,
      occurredAt: decision.now,
      configVersion: decision.configVersion,
    },
  ]);
}
