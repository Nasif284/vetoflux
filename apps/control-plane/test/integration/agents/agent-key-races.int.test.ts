import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { ArchiveAgentUseCase } from "../../../src/modules/agents/application/use-cases/archive-agent.use-case.ts";
import { CreateAgentKeyUseCase } from "../../../src/modules/agents/application/use-cases/create-agent-key.use-case.ts";
import { HmacAgentKeyHasher } from "../../../src/modules/agents/infrastructure/services/crypto/hmac-agent-key-hasher.ts";
import { RandomAgentKeySecretGenerator } from "../../../src/modules/agents/infrastructure/services/crypto/random-agent-key-secret-generator.ts";
import { PrismaAgentsTransaction } from "../../../src/modules/agents/infrastructure/services/prisma/prisma-agents-transaction.ts";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { UserId } from "../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { FixedClock } from "../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../fakes/shared/services/sequential-id-generator.ts";
import {
  USER_A,
  WORKSPACE_A,
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
} from "../upstreams/upstreams-seed.ts";
import { seedAdminAgent, seedAdminKey } from "./agents-seed.ts";

const AGENT_1 = rowId(201);
const PEPPER = new Uint8Array(32).fill(11);
const ROUNDS = 8;

describe("agent key races", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let createKey: CreateAgentKeyUseCase;
  let archiveAgent: ArchiveAgentUseCase;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 6 });
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    const ids = new SequentialIdGenerator();
    const clock = new FixedClock(new Date("2026-12-21T09:00:00Z"));
    const transaction = new PrismaAgentsTransaction(app, { newId: () => ids.newId() });
    createKey = new CreateAgentKeyUseCase({
      transaction,
      generator: new RandomAgentKeySecretGenerator(),
      hasher: new HmacAgentKeyHasher(PEPPER),
      ids,
      clock,
    });
    archiveAgent = new ArchiveAgentUseCase({ transaction, clock });
  });

  const workspaceId = WorkspaceId.create(WORKSPACE_A);
  const userId = UserId.create(USER_A);

  function createKeyFor(agentId: string) {
    return createKey.execute({ workspaceId, userId, ip: null, agentId });
  }

  async function activeKeyCount(agentId: string): Promise<number> {
    const rows = await admin.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM agent_keys
      WHERE agent_id = ${agentId}::uuid AND revoked_at IS NULL`;
    return Number(rows[0]?.n);
  }

  it("two parallel CreateAgentKey for an agent with one active key: exactly one succeeds", async () => {
    await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
    await seedAdminKey(admin, {
      id: rowId(501),
      workspaceId: WORKSPACE_A,
      agentId: AGENT_1,
      hashByte: 1,
    });

    const outcomes = await Promise.allSettled([createKeyFor(AGENT_1), createKeyFor(AGENT_1)]);

    const rejected = outcomes.filter((outcome) => outcome.status === "rejected");
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason: unknown = rejected[0]?.reason;
    expect(reason).toBeInstanceOf(DomainError);
    expect((reason as DomainError).code).toBe(ErrorCodes.KEY_LIMIT);
    expect(await activeKeyCount(AGENT_1)).toBe(2);
  });

  it("records one key.created event for the winner only", async () => {
    await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
    await seedAdminKey(admin, {
      id: rowId(501),
      workspaceId: WORKSPACE_A,
      agentId: AGENT_1,
      hashByte: 1,
    });

    await Promise.allSettled([createKeyFor(AGENT_1), createKeyFor(AGENT_1)]);

    const events = await admin.$queryRaw<{ eventType: string }[]>`
      SELECT event_type AS "eventType" FROM outbox_events`;
    expect(events.map((event) => event.eventType)).toEqual(["key.created"]);
  });

  it("stores the HMAC of the returned secret and never the secret itself", async () => {
    await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");

    const created = await createKeyFor(AGENT_1);

    const rows = await admin.$queryRaw<{ keyHash: Uint8Array; keyPrefix: string }[]>`
      SELECT key_hash AS "keyHash", key_prefix AS "keyPrefix" FROM agent_keys`;
    const expected = new HmacAgentKeyHasher(PEPPER).hash(created.secret).bytes();
    expect(new Uint8Array(rows[0]?.keyHash ?? [])).toEqual(expected);
    expect(rows[0]?.keyPrefix).toBe(created.secret.reveal().slice(0, 12));
    expect(rows[0]?.keyPrefix).not.toBe(created.secret.reveal());
  });

  it("ArchiveAgent racing CreateAgentKey: never an active key on an archived agent", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const agentId = rowId(600 + round);
      await seedAdminAgent(admin, agentId, WORKSPACE_A, `bot-${String(round)}`);

      const [created, archived] = await Promise.allSettled([
        createKeyFor(agentId),
        archiveAgent.execute({ workspaceId, userId, ip: null, agentId }),
      ]);

      expect(archived.status).toBe("fulfilled");
      if (created.status === "rejected") {
        expect((created.reason as DomainError).code).toBe(ErrorCodes.CONFLICT);
      }
      const agents = await admin.$queryRaw<{ archivedAt: Date | null }[]>`
        SELECT archived_at AS "archivedAt" FROM agents WHERE id = ${agentId}::uuid`;
      expect(agents[0]?.archivedAt).not.toBeNull();
      expect(await activeKeyCount(agentId)).toBe(0);
    }
  });
});
