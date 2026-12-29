import { decodeConfigChanged } from "@vetoflux/events";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { IConfigChange } from "../../../../src/modules/upstreams/application/ports/repositories/config-change-outbox.repository.port.ts";
import { ConfigChangeEntityTypes } from "../../../../src/modules/upstreams/domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../../../src/modules/upstreams/domain/enums/config-change-event-type.enum.ts";
import { PrismaConfigChangeOutboxRepository } from "../../../../src/modules/upstreams/infrastructure/repositories/prisma-config-change-outbox.repository.ts";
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
  seedUsersAndWorkspaces,
} from "../upstreams-seed.ts";

const ENTITY_ID = rowId(101);

interface IStoredEvent {
  id: string;
  workspaceId: string;
  topic: string;
  eventType: string;
  schemaVersion: number;
  payload: Uint8Array;
}

function aChange(overrides: Partial<IConfigChange> = {}): IConfigChange {
  return {
    workspaceId: WorkspaceId.create(WORKSPACE_A),
    eventType: ConfigChangeEventTypes.UPSTREAM_CREATED,
    entityType: ConfigChangeEntityTypes.UPSTREAM,
    entityId: ENTITY_ID,
    entityNameAtEvent: "github-mcp",
    actorUserId: UserId.create(USER_A),
    actorIp: "203.0.113.7",
    changedFields: ["baseUrl", "status"],
    summary: "Upstream created.",
    occurredAt: new Date("2026-12-21T09:00:00Z"),
    configVersion: 42n,
    ...overrides,
  };
}

describe("PrismaConfigChangeOutboxRepository (upstreams)", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 4 });
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
  });

  function record(change: IConfigChange, ids = new SequentialIdGenerator()): Promise<void> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      new PrismaConfigChangeOutboxRepository(tx, { newId: () => ids.newId() }).record(change),
    );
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

  it("stores one row with the topic, event type, schema version, workspace and a generated id", async () => {
    const ids = new SequentialIdGenerator();

    await record(aChange(), ids);

    const event = await onlyEvent();
    expect(event.id).toBe(ids.issued[0]);
    expect(event.workspaceId).toBe(WORKSPACE_A);
    expect(event.topic).toBe("vf.config-changes.v1");
    expect(event.eventType).toBe("upstream.created");
    expect(event.schemaVersion).toBe(1);
  });

  it("keeps the entity name at the event in the payload", async () => {
    await record(aChange());

    const decoded = decodeConfigChanged(new Uint8Array((await onlyEvent()).payload));

    expect(decoded.entityNameAtEvent).toBe("github-mcp");
  });

  it("stores a payload that decodes to the change type, entity, actor, fields and summary", async () => {
    await record(
      aChange({
        eventType: ConfigChangeEventTypes.CREDENTIAL_ROTATED,
        entityType: ConfigChangeEntityTypes.UPSTREAM_CREDENTIAL,
        summary: "Upstream credential rotated.",
      }),
    );

    const decoded = decodeConfigChanged(new Uint8Array((await onlyEvent()).payload));

    expect(decoded).toEqual({
      changeType: "credential.rotated",
      entityType: "upstream_credential",
      entityId: ENTITY_ID,
      entityNameAtEvent: "github-mcp",
      actorUserId: USER_A,
      actorIp: "203.0.113.7",
      changedFields: ["baseUrl", "status"],
      summary: "Upstream credential rotated.",
      configVersion: 42n,
      policyVersionNo: 0,
    });
  });

  it("stores an empty actor id and actor ip when the actor is null", async () => {
    await record(aChange({ actorUserId: null, actorIp: null }));

    const decoded = decodeConfigChanged(new Uint8Array((await onlyEvent()).payload));

    expect(decoded.actorUserId).toBe("");
    expect(decoded.actorIp).toBe("");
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
