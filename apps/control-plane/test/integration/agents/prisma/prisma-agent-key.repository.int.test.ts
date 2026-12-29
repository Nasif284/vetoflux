import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { AgentKey } from "../../../../src/modules/agents/domain/entities/agent-key.entity.ts";
import { AgentKeyModes } from "../../../../src/modules/agents/domain/enums/agent-key-mode.enum.ts";
import { KeyRevokeReasons } from "../../../../src/modules/agents/domain/enums/key-revoke-reason.enum.ts";
import { AgentId } from "../../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import { AgentKeyHash } from "../../../../src/modules/agents/domain/value-objects/agent-key-hash.value-object.ts";
import { AgentKeyId } from "../../../../src/modules/agents/domain/value-objects/agent-key-id.value-object.ts";
import { AgentKeyPrefix } from "../../../../src/modules/agents/domain/value-objects/agent-key-prefix.value-object.ts";
import { PrismaAgentKeyRepository } from "../../../../src/modules/agents/infrastructure/repositories/prisma-agent-key.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import {
  USER_A,
  WORKSPACE_A,
  WORKSPACE_B,
  rejectionOf,
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
} from "../../upstreams/upstreams-seed.ts";
import { seedAdminAgent, seedAdminKey } from "../agents-seed.ts";

const AGENT_1 = rowId(201);
const AGENT_2 = rowId(202);
const AGENT_B = rowId(290);
const KEY_1 = rowId(501);
const KEY_2 = rowId(502);
const KEY_3 = rowId(503);
const KEY_B = rowId(590);
const NOW = new Date("2026-12-12T10:00:00Z");
const FIRST_PAGE = Pagination.create(1, 50);

interface IStoredKey {
  keyHash: Uint8Array;
  keyPrefix: string;
  mode: string;
  revokedAt: Date | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

describe("PrismaAgentKeyRepository", () => {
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
    await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
    await seedAdminAgent(admin, AGENT_2, WORKSPACE_A, "billing-bot");
    await seedAdminAgent(admin, AGENT_B, WORKSPACE_B, "other-bot");
  });

  const scopeA = WorkspaceId.create(WORKSPACE_A);
  const agent1 = AgentId.create(AGENT_1);

  function inWorkspaceA<T>(work: (repository: PrismaAgentKeyRepository) => Promise<T>): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      work(new PrismaAgentKeyRepository(tx)),
    );
  }

  async function storedKey(id: string): Promise<IStoredKey> {
    const rows = await admin.$queryRaw<IStoredKey[]>`
      SELECT key_hash AS "keyHash", key_prefix AS "keyPrefix", mode,
             revoked_at AS "revokedAt", revoked_by::text AS "revokedBy",
             revoke_reason AS "revokeReason"
      FROM agent_keys WHERE id = ${id}::uuid`;
    const [row] = rows;
    if (row === undefined) {
      throw new Error("expected a stored key");
    }
    return row;
  }

  function issuedKey(id: string, options: { expiresAt?: Date | null; createdAt?: Date } = {}) {
    return AgentKey.issue({
      id: AgentKeyId.create(id),
      workspaceId: scopeA,
      agentId: agent1,
      mode: AgentKeyModes.LIVE,
      prefix: AgentKeyPrefix.create("vf_live_abcd"),
      expiresAt: options.expiresAt ?? null,
      now: options.createdAt ?? new Date("2026-12-12T09:00:00Z"),
      createdBy: UserId.create(USER_A),
    });
  }

  function hashOf(byte: number): AgentKeyHash {
    return AgentKeyHash.create(new Uint8Array(32).fill(byte));
  }

  async function loadKey(id: string): Promise<AgentKey> {
    const key = await inWorkspaceA((repository) =>
      repository.findById(scopeA, AgentKeyId.create(id)),
    );
    if (key === null) {
      throw new Error("expected the seeded key");
    }
    return key;
  }

  describe("insert", () => {
    it("stores the hash passed in, which the admin client reads back byte for byte", async () => {
      await inWorkspaceA((repository) => repository.insert(issuedKey(KEY_1), hashOf(7)));

      const stored = await storedKey(KEY_1);

      expect(new Uint8Array(stored.keyHash)).toEqual(new Uint8Array(32).fill(7));
      expect(stored.keyPrefix).toBe("vf_live_abcd");
      expect(stored.mode).toBe("live");
    });

    it("reads the inserted key back with its prefix, mode, expiry and creator", async () => {
      const expiresAt = new Date("2027-03-01T00:00:00Z");
      await inWorkspaceA((repository) =>
        repository.insert(issuedKey(KEY_1, { expiresAt }), hashOf(7)),
      );

      const found = await loadKey(KEY_1);

      expect(found.agentId.value).toBe(AGENT_1);
      expect(found.prefix.value).toBe("vf_live_abcd");
      expect(found.mode).toBe(AgentKeyModes.LIVE);
      expect(found.expiresAt).toEqual(expiresAt);
      expect(found.createdBy?.value).toBe(USER_A);
      expect(found.revokedAt).toBeNull();
    });

    it("rejects a hash that is already stored", async () => {
      await seedAdminKey(admin, {
        id: KEY_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 7,
      });

      const error = await rejectionOf(
        inWorkspaceA((repository) => repository.insert(issuedKey(KEY_2), hashOf(7))),
      );

      expect(String(error)).toMatch(/uq_agent_keys__key_hash|unique/i);
    });

    it("refuses a key for workspace B under workspace A's context", async () => {
      const foreign = AgentKey.issue({
        id: AgentKeyId.create(KEY_B),
        workspaceId: WorkspaceId.create(WORKSPACE_B),
        agentId: AgentId.create(AGENT_B),
        mode: AgentKeyModes.LIVE,
        prefix: AgentKeyPrefix.create("vf_live_abcd"),
        expiresAt: null,
        now: NOW,
        createdBy: UserId.create(USER_A),
      });

      const error = await rejectionOf(
        inWorkspaceA((repository) => repository.insert(foreign, hashOf(9))),
      );

      expect(String(error)).toMatch(/row-level security/i);
    });
  });

  describe("reads", () => {
    it("PrismaAgentKeyRepository never selects key_hash (runs as s4_app and succeeds)", async () => {
      await seedAdminKey(admin, {
        id: KEY_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 1,
        createdAt: "2026-12-12T08:00:00Z",
      });
      await seedAdminKey(admin, {
        id: KEY_2,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 2,
        createdAt: "2026-12-12T09:00:00Z",
      });

      const results = await inWorkspaceA(async (repository) => {
        await expect(repository.insert(issuedKey(KEY_3), hashOf(3))).resolves.toBeUndefined();
        return {
          count: await repository.countActiveAt(agent1, NOW),
          found: await repository.findById(scopeA, AgentKeyId.create(KEY_1)),
          page: await repository.listByAgent(agent1, FIRST_PAGE),
          active: await repository.listActiveByAgent(agent1, NOW),
        };
      });

      expect(results.count).toBe(3);
      expect(results.found?.id.value).toBe(KEY_1);
      expect(results.page.totalItems).toBe(3);
      expect(results.active).toHaveLength(3);
    });

    it("returns no hash on any key it reads", async () => {
      await seedAdminKey(admin, {
        id: KEY_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 1,
      });

      const found = await loadKey(KEY_1);

      expect(JSON.stringify(Object.getOwnPropertyNames(found))).not.toMatch(/hash/i);
      expect(Reflect.has(found, "hash")).toBe(false);
      expect(Reflect.has(found, "keyHash")).toBe(false);
    });

    it("countActiveAt and listActiveByAgent exclude revoked keys and keys expired at now", async () => {
      await seedAdminKey(admin, {
        id: KEY_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 1,
        createdAt: "2026-12-10T09:00:00Z",
      });
      await seedAdminKey(admin, {
        id: KEY_2,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 2,
        createdAt: "2026-12-10T09:00:00Z",
        revokedAt: "2026-12-11T09:00:00Z",
      });
      await seedAdminKey(admin, {
        id: KEY_3,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 3,
        createdAt: "2026-12-10T09:00:00Z",
        expiresAt: NOW.toISOString(),
      });
      await seedAdminKey(admin, {
        id: rowId(504),
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 4,
        createdAt: "2026-12-10T09:00:00Z",
        expiresAt: "2026-12-12T10:00:01Z",
      });

      const count = await inWorkspaceA((repository) => repository.countActiveAt(agent1, NOW));
      const active = await inWorkspaceA((repository) => repository.listActiveByAgent(agent1, NOW));

      expect(count).toBe(2);
      expect(active.map((key) => key.id.value).sort()).toEqual([KEY_1, rowId(504)]);
    });

    it("counts and lists only the given agent's keys", async () => {
      await seedAdminKey(admin, {
        id: KEY_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_2,
        hashByte: 1,
      });

      const count = await inWorkspaceA((repository) => repository.countActiveAt(agent1, NOW));
      const active = await inWorkspaceA((repository) => repository.listActiveByAgent(agent1, NOW));

      expect(count).toBe(0);
      expect(active).toEqual([]);
    });

    it("findById returns revoked and expired keys, and null for another workspace's key", async () => {
      await seedAdminKey(admin, {
        id: KEY_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 1,
        revokedAt: "2026-12-11T09:00:00Z",
      });
      await seedAdminKey(admin, {
        id: KEY_B,
        workspaceId: WORKSPACE_B,
        agentId: AGENT_B,
        hashByte: 9,
      });

      const revoked = await loadKey(KEY_1);
      const foreign = await inWorkspaceA((repository) =>
        repository.findById(scopeA, AgentKeyId.create(KEY_B)),
      );
      const foreignWithItsOwnScope = await inWorkspaceA((repository) =>
        repository.findById(WorkspaceId.create(WORKSPACE_B), AgentKeyId.create(KEY_B)),
      );

      expect(revoked.revokedAt).toEqual(new Date("2026-12-11T09:00:00Z"));
      expect(revoked.revokeReason).toBe(KeyRevokeReasons.OTHER);
      expect(revoked.revokedBy?.value).toBe(USER_A);
      expect(foreign).toBeNull();
      expect(foreignWithItsOwnScope).toBeNull();
    });

    it("listByAgent returns every key newest first with the total, and slices pages", async () => {
      await seedAdminKey(admin, {
        id: KEY_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 1,
        createdAt: "2026-12-10T09:00:00Z",
      });
      await seedAdminKey(admin, {
        id: KEY_2,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 2,
        createdAt: "2026-12-12T09:00:00Z",
        revokedAt: "2026-12-12T09:30:00Z",
      });
      await seedAdminKey(admin, {
        id: KEY_3,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 3,
        createdAt: "2026-12-11T09:00:00Z",
      });

      const all = await inWorkspaceA((repository) => repository.listByAgent(agent1, FIRST_PAGE));
      const second = await inWorkspaceA((repository) =>
        repository.listByAgent(agent1, Pagination.create(2, 2)),
      );

      expect(all.items.map((key) => key.id.value)).toEqual([KEY_2, KEY_3, KEY_1]);
      expect(all.totalItems).toBe(3);
      expect(second.items.map((key) => key.id.value)).toEqual([KEY_1]);
      expect(second.totalItems).toBe(3);
    });

    it("listByAgent returns nothing for an agent of another workspace", async () => {
      await seedAdminKey(admin, {
        id: KEY_B,
        workspaceId: WORKSPACE_B,
        agentId: AGENT_B,
        hashByte: 9,
      });

      const page = await inWorkspaceA((repository) =>
        repository.listByAgent(AgentId.create(AGENT_B), FIRST_PAGE),
      );

      expect(page).toEqual({ items: [], totalItems: 0 });
    });
  });

  describe("a key whose creator's user row was deleted (created_by set to NULL)", () => {
    beforeEach(async () => {
      await seedAdminKey(admin, {
        id: KEY_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 1,
      });
      await admin.$executeRaw`UPDATE agent_keys SET created_by = NULL WHERE id = ${KEY_1}::uuid`;
    });

    it("still reads the key, with no creator", async () => {
      const key = await loadKey(KEY_1);
      const listed = await inWorkspaceA((repository) => repository.listActiveByAgent(agent1, NOW));

      expect(key.createdBy).toBeNull();
      expect(listed.map((item) => item.id.value)).toEqual([KEY_1]);
    });

    it("can still be revoked, so a leaked key never outlives its creator's account", async () => {
      const key = await loadKey(KEY_1);
      key.revoke(UserId.create(USER_A), KeyRevokeReasons.COMPROMISED, NOW);

      await inWorkspaceA((repository) => repository.markRevoked(key));

      expect((await storedKey(KEY_1)).revokedAt).toEqual(NOW);
    });
  });

  describe("markRevoked", () => {
    beforeEach(async () => {
      await seedAdminKey(admin, {
        id: KEY_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        hashByte: 1,
      });
    });

    it("stores the revocation time, user and reason and leaves the hash alone", async () => {
      const key = await loadKey(KEY_1);
      key.revoke(UserId.create(USER_A), KeyRevokeReasons.COMPROMISED, NOW);

      await inWorkspaceA((repository) => repository.markRevoked(key));

      const stored = await storedKey(KEY_1);
      expect(stored.revokedAt).toEqual(NOW);
      expect(stored.revokedBy).toBe(USER_A);
      expect(stored.revokeReason).toBe("compromised");
      expect(new Uint8Array(stored.keyHash)).toEqual(new Uint8Array(32).fill(1));
    });

    it("throws keyAlreadyRevoked when the row was revoked first, and keeps the first revocation", async () => {
      const stale = await loadKey(KEY_1);
      await admin.$executeRaw`
        UPDATE agent_keys SET revoked_at = '2026-12-11T09:00:00Z', revoked_by = ${USER_A}::uuid,
                              revoke_reason = 'unused'
        WHERE id = ${KEY_1}::uuid`;
      stale.revoke(UserId.create(USER_A), KeyRevokeReasons.COMPROMISED, NOW);

      const error = await rejectionOf(inWorkspaceA((repository) => repository.markRevoked(stale)));

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe(ErrorCodes.CONFLICT);
      expect((error as DomainError).message).toBe("The key is already revoked.");
      const stored = await storedKey(KEY_1);
      expect(stored.revokeReason).toBe("unused");
      expect(stored.revokedAt).toEqual(new Date("2026-12-11T09:00:00Z"));
    });

    it("two parallel revokes: one succeeds, the other gets keyAlreadyRevoked", async () => {
      let arrived = 0;
      let open: () => void = () => undefined;
      const bothLoaded = new Promise<void>((resolve) => {
        open = resolve;
      });
      const revokeOnce = (reason: typeof KeyRevokeReasons.OTHER | typeof KeyRevokeReasons.UNUSED) =>
        inWorkspaceA(async (repository) => {
          const key = await repository.findById(scopeA, AgentKeyId.create(KEY_1));
          arrived += 1;
          if (arrived === 2) {
            open();
          }
          await bothLoaded;
          key?.revoke(UserId.create(USER_A), reason, NOW);
          if (key === null) {
            throw new Error("expected the seeded key");
          }
          await repository.markRevoked(key);
        });

      const outcomes = await Promise.allSettled([
        revokeOnce(KeyRevokeReasons.OTHER),
        revokeOnce(KeyRevokeReasons.UNUSED),
      ]);

      const rejected = outcomes.filter((outcome) => outcome.status === "rejected");
      expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      const reason: unknown = rejected[0]?.reason;
      expect(reason).toBeInstanceOf(DomainError);
      expect((reason as DomainError).message).toBe("The key is already revoked.");
    });

    it("does not revoke another workspace's key", async () => {
      await seedAdminKey(admin, {
        id: KEY_B,
        workspaceId: WORKSPACE_B,
        agentId: AGENT_B,
        hashByte: 9,
      });
      const foreign = AgentKey.restore({
        id: AgentKeyId.create(KEY_B),
        workspaceId: WorkspaceId.create(WORKSPACE_B),
        agentId: AgentId.create(AGENT_B),
        mode: AgentKeyModes.LIVE,
        prefix: AgentKeyPrefix.create("vf_live_abcd"),
        expiresAt: null,
        lastUsedAt: null,
        revokedAt: NOW,
        revokedBy: UserId.create(USER_A),
        revokeReason: KeyRevokeReasons.OTHER,
        createdBy: UserId.create(USER_A),
        createdAt: NOW,
      });

      const error = await rejectionOf(
        inWorkspaceA((repository) => repository.markRevoked(foreign)),
      );

      expect(error).toBeInstanceOf(Error);
      expect((await storedKey(KEY_B)).revokedAt).toBeNull();
    });
  });
});
