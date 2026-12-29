import {
  CONFIG_CHANGED_SCHEMA_VERSION,
  CONFIG_CHANGES_TOPIC,
  decodeConfigChanged,
} from "@vetoflux/events";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import {
  writeConfigChange,
  type IConfigChangeRecord,
} from "../../../../src/shared/infrastructure/prisma/config-change-outbox-writer.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";
const EVENT_ID = "0190a1b2-0000-7000-8000-0000000000d1";
const ENTITY_ID = "0190a1b2-0000-7000-8000-0000000000e1";

interface IStoredEvent {
  id: string;
  workspaceId: string;
  topic: string;
  eventType: string;
  schemaVersion: number;
  payload: Uint8Array;
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function aRecord(overrides: Partial<IConfigChangeRecord> = {}): IConfigChangeRecord {
  return {
    id: EVENT_ID,
    workspaceId: WORKSPACE_A,
    eventType: "agent.created",
    entityType: "agent",
    entityId: ENTITY_ID,
    entityNameAtEvent: "billing-bot",
    actorUserId: USER_A,
    actorIp: "203.0.113.7",
    changedFields: ["name", "status"],
    summary: "Agent created.",
    configVersion: 42n,
    ...overrides,
  };
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

describe("writeConfigChange", () => {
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
    await admin.$executeRaw`TRUNCATE users, workspaces, outbox_events CASCADE`;
    await admin.$executeRaw`
      INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
      VALUES (${USER_A}::uuid, 'alice@example.com'::citext, 'Alice', 'stamp', now(), now())`;
    await admin.$executeRaw`
      INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
      VALUES (${WORKSPACE_A}::uuid, 'workspace-a', 'Workspace A', 'active', ${USER_A}::uuid, now()),
             (${WORKSPACE_B}::uuid, 'workspace-b', 'Workspace B', 'active', ${USER_A}::uuid, now())`;
  });

  async function storedEvents(): Promise<IStoredEvent[]> {
    return admin.$queryRaw<IStoredEvent[]>`
      SELECT id::text AS id, workspace_id::text AS "workspaceId", topic,
             event_type AS "eventType", schema_version AS "schemaVersion", payload
      FROM outbox_events ORDER BY created_at, id`;
  }

  async function onlyEvent(): Promise<IStoredEvent> {
    const events = await storedEvents();
    expect(events).toHaveLength(1);
    const [event] = events;
    if (event === undefined) {
      throw new Error("expected one event");
    }
    return event;
  }

  function inWorkspaceA(record: IConfigChangeRecord): Promise<void> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      writeConfigChange(tx, record),
    );
  }

  it("writeConfigChange is refused by RLS for a row of another workspace", async () => {
    const error = await rejectionOf(inWorkspaceA(aRecord({ workspaceId: WORKSPACE_B })));

    expect(String(error)).toMatch(/row-level security/i);
    expect(await storedEvents()).toEqual([]);
  });

  it("writeConfigChange stores one row whose payload decodes to the record, entity name included", async () => {
    await inWorkspaceA(aRecord());

    const event = await onlyEvent();
    expect(event.id).toBe(EVENT_ID);
    expect(event.workspaceId).toBe(WORKSPACE_A);
    expect(event.topic).toBe(CONFIG_CHANGES_TOPIC);
    expect(event.eventType).toBe("agent.created");
    expect(event.schemaVersion).toBe(CONFIG_CHANGED_SCHEMA_VERSION);
    expect(decodeConfigChanged(new Uint8Array(event.payload))).toEqual({
      changeType: "agent.created",
      entityType: "agent",
      entityId: ENTITY_ID,
      entityNameAtEvent: "billing-bot",
      actorUserId: USER_A,
      actorIp: "203.0.113.7",
      changedFields: ["name", "status"],
      summary: "Agent created.",
      configVersion: 42n,
      policyVersionNo: 0,
    });
  });

  it("writeConfigChange writes empty strings for a missing actor and IP", async () => {
    await inWorkspaceA(aRecord({ actorUserId: null, actorIp: null }));

    const decoded = decodeConfigChanged(new Uint8Array((await onlyEvent()).payload));
    expect(decoded.actorUserId).toBe("");
    expect(decoded.actorIp).toBe("");
  });

  it("writeConfigChange rolls back with the surrounding transaction", async () => {
    const error = await rejectionOf(
      withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, async (tx) => {
        await writeConfigChange(tx, aRecord());
        throw new Error("abort after the write");
      }),
    );

    expect(String(error)).toContain("abort after the write");
    expect(await storedEvents()).toEqual([]);
  });
});
