import {
  ToolChangeDetector as WireDetector,
  ToolChangeType as WireChangeType,
  type ToolChanged,
} from "@vetoflux/events";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import { writeToolChanges } from "../../../../shared/infrastructure/prisma/tool-change-outbox-writer.ts";
import type {
  IToolChange,
  IToolChangeOutboxRepository,
} from "../../application/ports/repositories/tool-change-outbox.repository.port.ts";
import {
  ToolChangeDetectors,
  type ToolChangeDetector,
} from "../../domain/enums/tool-change-detector.enum.ts";
import { ToolChangeTypes, type ToolChangeType } from "../../domain/enums/tool-change-type.enum.ts";

const WIRE_CHANGE_TYPES: Readonly<Record<ToolChangeType, WireChangeType>> = {
  [ToolChangeTypes.DISCOVERED]: WireChangeType.TOOL_CHANGE_TYPE_DISCOVERED,
  [ToolChangeTypes.DEFINITION_CHANGED]: WireChangeType.TOOL_CHANGE_TYPE_DEFINITION_CHANGED,
  [ToolChangeTypes.APPROVED]: WireChangeType.TOOL_CHANGE_TYPE_APPROVED,
  [ToolChangeTypes.REJECTED]: WireChangeType.TOOL_CHANGE_TYPE_REJECTED,
  [ToolChangeTypes.REMOVED]: WireChangeType.TOOL_CHANGE_TYPE_REMOVED,
};

const WIRE_DETECTORS: Readonly<Record<ToolChangeDetector, WireDetector>> = {
  [ToolChangeDetectors.SYNC_JOB]: WireDetector.TOOL_CHANGE_DETECTOR_SYNC_JOB,
  [ToolChangeDetectors.PERSON]: WireDetector.TOOL_CHANGE_DETECTOR_PERSON,
};

// An empty hash on the wire means there is no such definition.
function hashBytes(hash: Uint8Array | undefined): Buffer {
  return Buffer.from(hash ?? []);
}

function toMessage(change: IToolChange): ToolChanged {
  return {
    changeType: WIRE_CHANGE_TYPES[change.changeType],
    toolId: change.toolId.value,
    toolName: change.toolName,
    upstreamId: change.upstreamId.value,
    upstreamNameAtEvent: change.upstreamNameAtEvent,
    oldDescriptionHash: hashBytes(change.oldHashes?.description),
    newDescriptionHash: hashBytes(change.newHashes?.description),
    oldSchemaHash: hashBytes(change.oldHashes?.schema),
    newSchemaHash: hashBytes(change.newHashes?.schema),
    detectedBy: WIRE_DETECTORS[change.detectedBy],
    scanFindings: [],
    actorUserId: change.actorUserId?.value ?? "",
    toolHeld: change.toolHeld,
    configVersion: change.configVersion,
    actorIp: change.actorIp ?? "",
  };
}

export interface IToolChangeOutboxSettings {
  newId: () => string;
}

export class PrismaToolChangeOutboxRepository implements IToolChangeOutboxRepository {
  readonly #tx: TransactionClient;
  readonly #newId: () => string;

  constructor(tx: TransactionClient, settings: IToolChangeOutboxSettings) {
    this.#tx = tx;
    this.#newId = settings.newId;
  }

  async record(changes: readonly IToolChange[]): Promise<void> {
    const records = changes.map((change) => ({
      id: this.#newId(),
      workspaceId: change.workspaceId.value,
      eventType: `tool.${change.changeType}`,
      change: toMessage(change),
    }));
    await writeToolChanges(this.#tx, records);
  }
}
