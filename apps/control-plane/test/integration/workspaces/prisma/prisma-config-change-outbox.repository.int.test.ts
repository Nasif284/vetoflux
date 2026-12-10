import { decodeConfigChanged } from "@vetoflux/events";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { ConfigChange } from "../../../../src/modules/workspaces/application/ports/repositories/config-change-outbox.repository.port.ts";
import { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import { PrismaConfigChangeOutboxRepository } from "../../../../src/modules/workspaces/infrastructure/prisma/repositories/prisma-config-change-outbox.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  setInviteTokenHash,
  withUser,
  withWorkspace,
  type TransactionClient,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import { SequentialIdGenerator } from "../../../fakes/shared/services/sequential-id-generator.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_C = "0190a1b2-0000-7000-8000-00000000000c";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";
const ENTITY_ID = "0190a1b2-0000-7000-8000-0000000000e1";
const INVITE_ID = "0190a1b2-0000-7000-8000-0000000000f1";
const ACTOR_EMAIL = "alice.secret@example.com";
const INVITEE_EMAIL = "carol@example.com";
const TOKEN_HASH = new Uint8Array(32).fill(0xa1);
const TOKEN_HASH_HEX = Buffer.from(TOKEN_HASH).toString("hex");

interface StoredEvent {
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

function aChange(overrides: Partial<ConfigChange> = {}): ConfigChange {
  return {
    workspaceId: WorkspaceId.create(WORKSPACE_A),
    eventType: "membership.role_changed",
    entityType: "membership",
    entityId: ENTITY_ID,
    actorUserId: UserId.create(USER_A),
    actorIp: "203.0.113.7",
    changedFields: ["role"],
    summary: "Member role changed.",
    occurredAt: new Date("2026-12-09T08:30:00Z"),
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

describe("PrismaConfigChangeOutboxRepository", () => {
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
      VALUES (${USER_A}::uuid, ${ACTOR_EMAIL}::citext, 'Alice Secret', 'stamp', now(), now()),
             (${USER_C}::uuid, ${INVITEE_EMAIL}::citext, 'Carol', 'stamp', now(), now())`;
    await admin.$executeRaw`
      INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
      VALUES (${WORKSPACE_A}::uuid, 'workspace-a', 'Workspace A', 'active', ${USER_A}::uuid, now()),
             (${WORKSPACE_B}::uuid, 'workspace-b', 'Workspace B', 'active', ${USER_A}::uuid, now())`;
  });

  function newRepository(tx: TransactionClient, ids = new SequentialIdGenerator()) {
    return new PrismaConfigChangeOutboxRepository(tx, { newId: () => ids.newId() });
  }

  function inWorkspace(workspaceId: string, change: ConfigChange): Promise<void> {
    return withWorkspace(app, { workspaceId, userId: USER_A }, (tx) =>
      newRepository(tx).record(change),
    );
  }

  async function storedEvents(): Promise<StoredEvent[]> {
    return admin.$queryRaw<StoredEvent[]>`
      SELECT id::text AS id, workspace_id::text AS "workspaceId", topic,
             event_type AS "eventType", schema_version AS "schemaVersion", payload
      FROM outbox_events ORDER BY created_at, id`;
  }

  async function onlyEvent(): Promise<StoredEvent> {
    const events = await storedEvents();
    expect(events).toHaveLength(1);
    const [event] = events;
    if (event === undefined) {
      throw new Error("expected one event");
    }
    return event;
  }

  it("stores one row with the topic, event type, schema version, workspace and a generated id", async () => {
    const ids = new SequentialIdGenerator();

    await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      newRepository(tx, ids).record(aChange()),
    );

    const event = await onlyEvent();
    expect(event.id).toBe(ids.issued[0]);
    expect(event.workspaceId).toBe(WORKSPACE_A);
    expect(event.topic).toBe("vf.config-changes.v1");
    expect(event.eventType).toBe("membership.role_changed");
    expect(event.schemaVersion).toBe(1);
  });

  it("stores a payload that decodes to the change type, entity, actor, changed fields and summary", async () => {
    await inWorkspace(WORKSPACE_A, aChange({ changedFields: ["role", "updated_at"] }));

    const decoded = decodeConfigChanged(new Uint8Array((await onlyEvent()).payload));

    expect(decoded).toEqual({
      changeType: "membership.role_changed",
      entityType: "membership",
      entityId: ENTITY_ID,
      entityNameAtEvent: "",
      actorUserId: USER_A,
      actorIp: "203.0.113.7",
      changedFields: ["role", "updated_at"],
      summary: "Member role changed.",
      configVersion: 0n,
      policyVersionNo: 0,
    });
  });

  it("keeps every email address out of the stored payload", async () => {
    await inWorkspace(WORKSPACE_A, aChange());

    const text = Buffer.from((await onlyEvent()).payload).toString("latin1");

    expect(text).not.toContain(ACTOR_EMAIL);
    expect(text).not.toContain("@");
    expect(text).not.toContain("Alice");
  });

  it("stores an empty actor id and actor ip when the actor is null", async () => {
    await inWorkspace(WORKSPACE_A, aChange({ actorUserId: null, actorIp: null }));

    const decoded = decodeConfigChanged(new Uint8Array((await onlyEvent()).payload));

    expect(decoded.actorUserId).toBe("");
    expect(decoded.actorIp).toBe("");
  });

  it("refuses an event for workspace B under workspace A's context, and stores nothing", async () => {
    const error = await rejectionOf(
      withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
        newRepository(tx).record(aChange({ workspaceId: WorkspaceId.create(WORKSPACE_B) })),
      ),
    );

    expect(String(error)).toMatch(/row-level security/i);
    expect(await storedEvents()).toEqual([]);
  });

  it("gives s4_app no right to read the outbox back", async () => {
    await inWorkspace(WORKSPACE_A, aChange());

    const error = await rejectionOf(
      withWorkspace(
        app,
        { workspaceId: WORKSPACE_A, userId: USER_A },
        (tx) => tx.$queryRaw`SELECT id FROM outbox_events`,
      ),
    );

    expect(String(error)).toMatch(/permission denied/i);
  });

  describe("in an invite-token context, with no workspace id", () => {
    beforeEach(async () => {
      await admin.$executeRaw`
        INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by)
        VALUES (${INVITE_ID}::uuid, ${WORKSPACE_A}::uuid, ${INVITEE_EMAIL}::citext, 'viewer',
                decode(${TOKEN_HASH_HEX}, 'hex'), now() + interval '3 days', ${USER_A}::uuid)`;
    });

    function asInvitee<T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> {
      return withUser(app, USER_C, async (tx) => {
        await setInviteTokenHash(tx, TOKEN_HASH);
        return work(tx);
      });
    }

    function markAccepted(tx: TransactionClient): Promise<number> {
      return tx.$executeRaw`UPDATE invites SET accepted_at = now(), accepted_by = ${USER_C}::uuid`;
    }

    it("refuses a membership.added event while the invite is not accepted", async () => {
      const error = await rejectionOf(
        asInvitee((tx) =>
          newRepository(tx).record(
            aChange({ eventType: "membership.added", actorUserId: UserId.create(USER_C) }),
          ),
        ),
      );

      expect(String(error)).toMatch(/row-level security/i);
      expect(await storedEvents()).toEqual([]);
    });

    it("accepts a membership.added event once the invite is accepted by that user", async () => {
      await asInvitee(async (tx) => {
        await markAccepted(tx);
        await newRepository(tx).record(
          aChange({ eventType: "membership.added", actorUserId: UserId.create(USER_C) }),
        );
      });

      const event = await onlyEvent();
      expect(event.eventType).toBe("membership.added");
      expect(event.workspaceId).toBe(WORKSPACE_A);
    });

    it("refuses another event type even after the invite is accepted", async () => {
      const error = await rejectionOf(
        asInvitee(async (tx) => {
          await markAccepted(tx);
          await newRepository(tx).record(aChange({ eventType: "membership.removed" }));
        }),
      );

      expect(String(error)).toMatch(/row-level security/i);
      expect(await storedEvents()).toEqual([]);
    });
  });
});
