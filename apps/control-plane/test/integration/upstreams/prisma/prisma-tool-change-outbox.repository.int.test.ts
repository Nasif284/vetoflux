import {
  TOOL_CHANGED_SCHEMA_VERSION,
  TOOL_CHANGES_TOPIC,
  ToolChangeDetector,
  ToolChangeType as ToolChangeTypeMessage,
  decodeToolChanged,
} from "@vetoflux/events";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { IToolChange } from "../../../../src/modules/upstreams/application/ports/repositories/tool-change-outbox.repository.port.ts";
import { ToolChangeDetectors } from "../../../../src/modules/upstreams/domain/enums/tool-change-detector.enum.ts";
import { ToolChangeTypes } from "../../../../src/modules/upstreams/domain/enums/tool-change-type.enum.ts";
import { ToolId } from "../../../../src/modules/upstreams/domain/value-objects/tool-id.value-object.ts";
import { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import { PrismaToolChangeOutboxRepository } from "../../../../src/modules/upstreams/infrastructure/repositories/prisma-tool-change-outbox.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import { SequentialIdGenerator } from "../../../fakes/shared/services/sequential-id-generator.ts";
import {
  USER_A,
  WORKSPACE_A,
  WORKSPACE_B,
  rejectionOf,
  requireUrl,
  rowId,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "../upstreams-seed.ts";
import { fingerprintId, hashesOf, seedAdminTool, toolId } from "../tools-seed.ts";

const UPSTREAM_1 = rowId(101);
const TOOL_1 = toolId(1);
const DEFINITION_MARKER = "definition-marker-7f3k";

interface IStoredEvent {
  id: string;
  workspaceId: string;
  topic: string;
  eventType: string;
  schemaVersion: number;
  payload: Uint8Array;
}

function aChange(overrides: Partial<IToolChange> = {}): IToolChange {
  return {
    workspaceId: WorkspaceId.create(WORKSPACE_A),
    changeType: ToolChangeTypes.DEFINITION_CHANGED,
    toolId: ToolId.create(TOOL_1),
    toolName: "search",
    upstreamId: UpstreamId.create(UPSTREAM_1),
    upstreamNameAtEvent: "github-mcp",
    oldHashes: hashesOf(1, 2),
    newHashes: hashesOf(3, 4),
    detectedBy: ToolChangeDetectors.SYNC_JOB,
    actorUserId: UserId.create(USER_A),
    actorIp: "203.0.113.7",
    toolHeld: true,
    occurredAt: new Date("2026-12-24T09:00:00Z"),
    configVersion: 7n,
    ...overrides,
  };
}

describe("PrismaToolChangeOutboxRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"));
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");
    await seedAdminTool(admin, {
      id: TOOL_1,
      upstreamId: UPSTREAM_1,
      fingerprintId: fingerprintId(1),
      description: DEFINITION_MARKER,
    });
  });

  function recordAll(changes: IToolChange[], ids = new SequentialIdGenerator()): Promise<void> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      new PrismaToolChangeOutboxRepository(tx, { newId: () => ids.newId() }).record(changes),
    );
  }

  function record(change: IToolChange, ids?: SequentialIdGenerator): Promise<void> {
    return recordAll([change], ids);
  }

  async function onlyEvent(): Promise<IStoredEvent> {
    const events = await admin.$queryRaw<IStoredEvent[]>`
      SELECT id::text AS id, workspace_id::text AS "workspaceId", topic,
             event_type AS "eventType", schema_version AS "schemaVersion", payload
      FROM outbox_events`;
    expect(events).toHaveLength(1);
    const [event] = events;
    if (event === undefined) {
      throw new Error("expected one event");
    }
    return event;
  }

  async function decoded() {
    return decodeToolChanged(new Uint8Array((await onlyEvent()).payload));
  }

  it("stores one row with the topic, schema version, workspace and a generated id", async () => {
    const ids = new SequentialIdGenerator();

    await record(aChange(), ids);

    const event = await onlyEvent();
    expect(event.id).toBe(ids.issued[0]);
    expect(event.workspaceId).toBe(WORKSPACE_A);
    expect(event.topic).toBe(TOOL_CHANGES_TOPIC);
    expect(event.schemaVersion).toBe(TOOL_CHANGED_SCHEMA_VERSION);
  });

  it.each([
    [ToolChangeTypes.DISCOVERED, ToolChangeTypeMessage.TOOL_CHANGE_TYPE_DISCOVERED],
    [ToolChangeTypes.DEFINITION_CHANGED, ToolChangeTypeMessage.TOOL_CHANGE_TYPE_DEFINITION_CHANGED],
    [ToolChangeTypes.APPROVED, ToolChangeTypeMessage.TOOL_CHANGE_TYPE_APPROVED],
    [ToolChangeTypes.REJECTED, ToolChangeTypeMessage.TOOL_CHANGE_TYPE_REJECTED],
    [ToolChangeTypes.REMOVED, ToolChangeTypeMessage.TOOL_CHANGE_TYPE_REMOVED],
  ])("stores %s as the event type and the enum value", async (changeType, expected) => {
    await record(aChange({ changeType }));

    expect((await onlyEvent()).eventType).toBe(`tool.${changeType}`);
    expect((await decoded()).changeType).toBe(expected);
  });

  it.each([
    [ToolChangeDetectors.SYNC_JOB, ToolChangeDetector.TOOL_CHANGE_DETECTOR_SYNC_JOB],
    [ToolChangeDetectors.PERSON, ToolChangeDetector.TOOL_CHANGE_DETECTOR_PERSON],
  ])("stores the detector %s", async (detectedBy, expected) => {
    await record(aChange({ detectedBy }));

    expect((await decoded()).detectedBy).toBe(expected);
  });

  it("stores ids, names, 32-byte hashes, toolHeld and the actor", async () => {
    await record(aChange());

    const message = await decoded();

    expect(message.toolId).toBe(TOOL_1);
    expect(message.toolName).toBe("search");
    expect(message.upstreamId).toBe(UPSTREAM_1);
    expect(message.upstreamNameAtEvent).toBe("github-mcp");
    expect(Buffer.from(message.oldDescriptionHash)).toEqual(Buffer.alloc(32, 1));
    expect(Buffer.from(message.oldSchemaHash)).toEqual(Buffer.alloc(32, 2));
    expect(Buffer.from(message.newDescriptionHash)).toEqual(Buffer.alloc(32, 3));
    expect(Buffer.from(message.newSchemaHash)).toEqual(Buffer.alloc(32, 4));
    expect(message.toolHeld).toBe(true);
    expect(message.actorUserId).toBe(USER_A);
    expect(message.scanFindings).toEqual([]);
    expect(message.configVersion).toBe(7n);
    expect(message.actorIp).toBe("203.0.113.7");
  });

  it("stores empty hashes and an empty actor for null values", async () => {
    await record(
      aChange({
        oldHashes: null,
        newHashes: null,
        actorUserId: null,
        actorIp: null,
        toolHeld: false,
      }),
    );

    const message = await decoded();

    expect(message.oldDescriptionHash).toHaveLength(0);
    expect(message.oldSchemaHash).toHaveLength(0);
    expect(message.newDescriptionHash).toHaveLength(0);
    expect(message.newSchemaHash).toHaveLength(0);
    expect(message.actorUserId).toBe("");
    expect(message.actorIp).toBe("");
    expect(message.toolHeld).toBe(false);
  });

  it("stores one row for each change of a list, and none for an empty list", async () => {
    await recordAll([]);
    await recordAll([
      aChange({ toolName: "first" }),
      aChange({ toolName: "second", changeType: ToolChangeTypes.REMOVED }),
    ]);

    const rows = await admin.$queryRaw<{ eventType: string; payload: Uint8Array }[]>`
      SELECT event_type AS "eventType", payload FROM outbox_events ORDER BY id`;
    expect(
      rows.map(({ eventType, payload }) => [
        eventType,
        decodeToolChanged(new Uint8Array(payload)).toolName,
      ]),
    ).toEqual([
      ["tool.definition_changed", "first"],
      ["tool.removed", "second"],
    ]);
  });

  it("never puts the tool's definition in the payload", async () => {
    await record(aChange());

    const payload = Buffer.from((await onlyEvent()).payload).toString("latin1");

    expect(payload).not.toContain(DEFINITION_MARKER);
    expect(payload).not.toContain("inputSchema");
  });

  it("refuses an event for workspace B under workspace A's context, and stores nothing", async () => {
    const error = await rejectionOf(
      record(aChange({ workspaceId: WorkspaceId.create(WORKSPACE_B) })),
    );

    expect(String(error)).toMatch(/row-level security/i);
    const rows = await admin.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM outbox_events`;
    expect(rows[0]?.n).toBe(0n);
  });
});
