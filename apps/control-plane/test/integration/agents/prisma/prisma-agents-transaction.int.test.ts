import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { decodeConfigChanged } from "@vetoflux/events";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { AgentKey } from "../../../../src/modules/agents/domain/entities/agent-key.entity.ts";
import { AgentKeyModes } from "../../../../src/modules/agents/domain/enums/agent-key-mode.enum.ts";
import { ConfigChangeEntityTypes } from "../../../../src/modules/agents/domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../../../src/modules/agents/domain/enums/config-change-event-type.enum.ts";
import { KeyRevokeReasons } from "../../../../src/modules/agents/domain/enums/key-revoke-reason.enum.ts";
import { AgentId } from "../../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import { AgentKeyHash } from "../../../../src/modules/agents/domain/value-objects/agent-key-hash.value-object.ts";
import { AgentKeyId } from "../../../../src/modules/agents/domain/value-objects/agent-key-id.value-object.ts";
import { AgentKeyPrefix } from "../../../../src/modules/agents/domain/value-objects/agent-key-prefix.value-object.ts";
import { UpstreamId } from "../../../../src/modules/agents/domain/value-objects/upstream-id.value-object.ts";
import { PrismaAgentsTransaction } from "../../../../src/modules/agents/infrastructure/services/prisma/prisma-agents-transaction.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { ConfigPublicationReasons } from "../../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { SequentialIdGenerator } from "../../../fakes/shared/services/sequential-id-generator.ts";
import {
  USER_A,
  USER_B,
  WORKSPACE_A,
  WORKSPACE_B,
  rejectionOf,
  requireUrl,
  rowId,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "../../upstreams/upstreams-seed.ts";
import { buildAgent, seedAdminAgent } from "../agents-seed.ts";

const AGENT_1 = rowId(201);
const AGENT_B = rowId(290);
const UPSTREAM_1 = rowId(101);
const UPSTREAM_B = rowId(190);
const KEY_1 = rowId(501);
const SETTINGS = ["app.user_id", "app.workspace_id"] as const;

interface ICountRow {
  n: bigint;
}

describe("PrismaAgentsTransaction", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let transaction: PrismaAgentsTransaction;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 1 });
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    const ids = new SequentialIdGenerator();
    transaction = new PrismaAgentsTransaction(app, { newId: () => ids.newId() });
  });

  const scopeA = { workspaceId: WorkspaceId.create(WORKSPACE_A), userId: UserId.create(USER_A) };

  async function count(
    table: "agents" | "agent_keys" | "outbox_events",
  ): Promise<bigint | undefined> {
    const rows =
      table === "agents"
        ? await admin.$queryRaw<ICountRow[]>`SELECT count(*) AS n FROM agents`
        : table === "agent_keys"
          ? await admin.$queryRaw<ICountRow[]>`SELECT count(*) AS n FROM agent_keys`
          : await admin.$queryRaw<ICountRow[]>`SELECT count(*) AS n FROM outbox_events`;
    return rows[0]?.n;
  }

  function aKey(): AgentKey {
    return AgentKey.issue({
      id: AgentKeyId.create(KEY_1),
      workspaceId: WorkspaceId.create(WORKSPACE_A),
      agentId: AgentId.create(AGENT_1),
      mode: AgentKeyModes.LIVE,
      prefix: AgentKeyPrefix.create("vf_live_abcd"),
      expiresAt: null,
      now: new Date("2026-12-21T09:00:00Z"),
      createdBy: UserId.create(USER_A),
    });
  }

  function aChange(configVersion = 0n) {
    return {
      workspaceId: WorkspaceId.create(WORKSPACE_A),
      eventType: ConfigChangeEventTypes.AGENT_CREATED,
      entityType: ConfigChangeEntityTypes.AGENT,
      entityId: AGENT_1,
      entityNameAtEvent: "support-bot",
      actorUserId: UserId.create(USER_A),
      actorIp: null,
      changedFields: [],
      summary: "Agent created.",
      occurredAt: new Date("2026-12-21T09:00:00Z"),
      configVersion,
    };
  }

  async function publicationState() {
    const rows = await admin.$queryRaw<{ configVersion: bigint; reason: string }[]>`
      SELECT config_version AS "configVersion", reason FROM config_publications`;
    const workspaces = await admin.$queryRaw<{ configVersion: bigint }[]>`
      SELECT config_version AS "configVersion" FROM workspaces WHERE id = ${WORKSPACE_A}::uuid`;
    return { rows, workspaceVersion: workspaces[0]?.configVersion };
  }

  async function eventVersions(): Promise<bigint[]> {
    const events = await admin.$queryRaw<{ payload: Uint8Array }[]>`
      SELECT payload FROM outbox_events`;
    return events.map((event) => decodeConfigChanged(new Uint8Array(event.payload)).configVersion);
  }

  it("hands out all six repositories on the same transaction", async () => {
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");

    await transaction.asWorkspace(scopeA, async (repositories) => {
      await repositories.agents.insert(buildAgent({ id: AGENT_1 }));
      await repositories.keys.insert(aKey(), AgentKeyHash.create(new Uint8Array(32).fill(1)));
      await repositories.configChanges.record(aChange());
      const upstream = await repositories.upstreams.lockForGrant(
        scopeA.workspaceId,
        UpstreamId.create(UPSTREAM_1),
      );
      expect(upstream?.name).toBe("github-mcp");
      expect(
        await repositories.grants.findFor(AgentId.create(AGENT_1), UpstreamId.create(UPSTREAM_1)),
      ).toBeNull();
    });

    expect(await count("agents")).toBe(1n);
    expect(await count("agent_keys")).toBe(1n);
    expect(await count("outbox_events")).toBe(1n);
  });

  it("sets the workspace context, so another workspace's agent is invisible", async () => {
    await seedAdminAgent(admin, AGENT_B, WORKSPACE_B, "other-bot");

    const found = await transaction.asWorkspace(scopeA, (repositories) =>
      repositories.agents.findById(WorkspaceId.create(WORKSPACE_B), AgentId.create(AGENT_B)),
    );

    expect(found).toBeNull();
  });

  it("sets the user context, so created_by of a recorded change comes from the scope's user", async () => {
    await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");
    await transaction.asWorkspace(
      { workspaceId: WorkspaceId.create(WORKSPACE_A), userId: UserId.create(USER_B) },
      async (repositories) => {
        const key = aKey();
        await repositories.keys.insert(key, AgentKeyHash.create(new Uint8Array(32).fill(1)));
        key.revoke(UserId.create(USER_B), KeyRevokeReasons.OTHER, new Date("2026-12-21T10:00:00Z"));
        await repositories.keys.markRevoked(key);
      },
    );

    const rows = await admin.$queryRaw<{ revokedBy: string }[]>`
      SELECT revoked_by::text AS "revokedBy" FROM agent_keys`;
    expect(rows[0]?.revokedBy).toBe(USER_B);
  });

  it("rolls back every write and rethrows the same error when the work throws", async () => {
    await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
    const failure = new DomainError(ErrorCodes.CONFLICT, "boom");

    const error = await rejectionOf(
      transaction.asWorkspace(scopeA, async (repositories) => {
        await repositories.keys.insert(aKey(), AgentKeyHash.create(new Uint8Array(32).fill(1)));
        await repositories.configChanges.record(aChange());
        throw failure;
      }),
    );

    expect(error).toBe(failure);
    expect(await count("agent_keys")).toBe(0n);
    expect(await count("outbox_events")).toBe(0n);
  });

  it("rolls back an inserted agent when the work throws", async () => {
    await rejectionOf(
      transaction.asWorkspace(scopeA, async (repositories) => {
        await repositories.agents.insert(buildAgent({ id: AGENT_1 }));
        await repositories.configChanges.record(aChange());
        throw new Error("boom");
      }),
    );

    expect(await count("agents")).toBe(0n);
    expect(await count("outbox_events")).toBe(0n);
  });

  it("commits the agents, the publication request and its event together", async () => {
    await transaction.asWorkspace(scopeA, async (repositories) => {
      await repositories.agents.insert(buildAgent({ id: AGENT_1 }));
      const version = await repositories.configPublications.request(
        ConfigPublicationReasons.AGENT_CHANGED,
      );
      await repositories.configChanges.record(aChange(version));
    });

    expect(await count("agents")).toBe(1n);
    expect(await publicationState()).toStrictEqual({
      rows: [{ configVersion: 1n, reason: ConfigPublicationReasons.AGENT_CHANGED }],
      workspaceVersion: 1n,
    });
    expect(await eventVersions()).toStrictEqual([1n]);
  });

  it("rolls back the agents, the version bump, the pending row and the event", async () => {
    const failure = new Error("boom after the request");

    const error = await rejectionOf(
      transaction.asWorkspace(scopeA, async (repositories) => {
        await repositories.agents.insert(buildAgent({ id: AGENT_1 }));
        const version = await repositories.configPublications.request(
          ConfigPublicationReasons.AGENT_CHANGED,
        );
        await repositories.configChanges.record(aChange(version));
        throw failure;
      }),
    );

    expect(error).toBe(failure);
    expect(await count("agents")).toBe(0n);
    expect(await publicationState()).toStrictEqual({ rows: [], workspaceVersion: 0n });
    expect(await eventVersions()).toStrictEqual([]);
  });

  it("returns what the work returns", async () => {
    const result = await transaction.asWorkspace(scopeA, () => Promise.resolve("done"));

    expect(result).toBe("done");
  });

  it("leaves no workspace or user context on the connection afterwards", async () => {
    await transaction.asWorkspace(scopeA, () => Promise.resolve());

    for (const setting of SETTINGS) {
      const rows = await app.$queryRaw<{ value: string | null }[]>`
        SELECT NULLIF(current_setting(${setting}, true), '') AS value`;
      expect(rows[0]?.value).toBeNull();
    }
  });

  it("does not see workspace B's upstream through the grant lock", async () => {
    await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");

    const found = await transaction.asWorkspace(scopeA, (repositories) =>
      repositories.upstreams.lockForGrant(scopeA.workspaceId, UpstreamId.create(UPSTREAM_B)),
    );

    expect(found).toBeNull();
  });
});
