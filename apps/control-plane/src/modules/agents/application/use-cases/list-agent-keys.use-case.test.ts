import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryAgentsStore } from "../../../../../test/fakes/agents/repositories/in-memory-agents-store.ts";
import { InMemoryAgentsTransaction } from "../../../../../test/fakes/agents/services/in-memory-agents-transaction.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AgentKey } from "../../domain/entities/agent-key.entity.ts";
import { AgentEnvironments } from "../../domain/enums/agent-environment.enum.ts";
import { AgentKeyModes } from "../../domain/enums/agent-key-mode.enum.ts";
import { AgentKeyStates } from "../../domain/enums/agent-key-state.enum.ts";
import { KeyRevokeReasons } from "../../domain/enums/key-revoke-reason.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import { AgentId } from "../../domain/value-objects/agent-id.value-object.ts";
import { AgentKeyHash } from "../../domain/value-objects/agent-key-hash.value-object.ts";
import { AgentKeyId } from "../../domain/value-objects/agent-key-id.value-object.ts";
import { AgentKeyPrefix } from "../../domain/value-objects/agent-key-prefix.value-object.ts";
import { CreateAgentUseCase } from "./create-agent.use-case.ts";
import { ListAgentKeysUseCase } from "./list-agent-keys.use-case.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const KEY_1 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb1";
const KEY_2 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb2";
const KEY_3 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb3";
const KEY_4 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb4";

interface ISeedKeyOptions {
  createdAt?: Date;
  expiresAt?: Date | null;
  revoked?: boolean;
}

function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const listKeys = new ListAgentKeysUseCase({ transaction, clock });

  async function seed(name = "support-bot"): Promise<string> {
    const result = await createAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: null,
      name,
      environment: AgentEnvironments.PRODUCTION,
    });
    return result.id;
  }

  function seedKey(
    agentId: string,
    keyId: string,
    hashByte: number,
    options: ISeedKeyOptions = {},
  ): void {
    const createdAt = options.createdAt ?? new Date(T0.getTime() - 3600 * 1000);
    const key = AgentKey.issue({
      id: AgentKeyId.create(keyId),
      workspaceId: WORKSPACE_ID,
      agentId: AgentId.create(agentId),
      mode: AgentKeyModes.LIVE,
      prefix: AgentKeyPrefix.create("vf_live_abcd"),
      expiresAt: options.expiresAt ?? null,
      now: createdAt,
      createdBy: USER_ID,
    });
    if (options.revoked === true) {
      key.revoke(USER_ID, KeyRevokeReasons.COMPROMISED, createdAt);
    }
    store.keys.push({ key, hash: AgentKeyHash.create(new Uint8Array(32).fill(hashByte)) });
  }

  function input(agentId: string) {
    return { workspaceId: WORKSPACE_ID, userId: USER_ID, agentId };
  }

  return { store, transaction, clock, listKeys, seed, seedKey, input };
}

async function failureOf(work: Promise<unknown>): Promise<DomainError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof DomainError) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected the call to be rejected");
}

describe("ListAgentKeys: invalid paging is refused before any I/O", () => {
  it("refuses page 0 and limit 101 without opening a transaction", async () => {
    const { listKeys, input, seed, transaction } = setup();
    const id = await seed();
    transaction.workspacesSeen.length = 0;

    const badPage = await failureOf(listKeys.execute({ ...input(id), page: 0 }));
    const badLimit = await failureOf(listKeys.execute({ ...input(id), limit: 101 }));

    expect(badPage.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(badPage.details).toStrictEqual([{ field: "page", rule: ErrorRules.RANGE }]);
    expect(badLimit.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(badLimit.details).toStrictEqual([{ field: "limit", rule: ErrorRules.RANGE }]);
    expect(transaction.workspacesSeen).toStrictEqual([]);
    expect(transaction.repositories.keys.calls).toBe(0);
  });
});

describe("ListAgentKeys: not found", () => {
  it("answers agentNotFound for a malformed id without any I/O", async () => {
    const { listKeys, input, transaction } = setup();

    const error = await failureOf(listKeys.execute(input("nope")));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
    expect(transaction.workspacesSeen).toStrictEqual([]);
  });

  it("answers agentNotFound for an unknown id", async () => {
    const { listKeys, input } = setup();

    const error = await failureOf(listKeys.execute(input(UNKNOWN_ID)));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
  });

  it("answers the same agentNotFound for another workspace's agent and lists no keys", async () => {
    const { listKeys, input, seed, seedKey, transaction } = setup();
    const id = await seed();
    seedKey(id, KEY_1, 1);

    const error = await failureOf(
      listKeys.execute({ ...input(id), workspaceId: OTHER_WORKSPACE_ID }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
    expect(transaction.repositories.keys.calls).toBe(0);
  });
});

describe("ListAgentKeys: what is listed", () => {
  it("runs one transaction scoped to the workspace and the acting user", async () => {
    const { listKeys, input, seed, transaction } = setup();
    const id = await seed();
    transaction.workspacesSeen.length = 0;

    await listKeys.execute(input(id));

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
  });

  it("lists the keys newest first", async () => {
    const { listKeys, input, seed, seedKey } = setup();
    const id = await seed();
    seedKey(id, KEY_1, 1, { createdAt: new Date("2026-12-18T10:00:00Z") });
    seedKey(id, KEY_2, 2, { createdAt: new Date("2026-12-19T10:00:00Z") });

    const result = await listKeys.execute(input(id));

    expect(result.items.map((item) => item.id)).toStrictEqual([KEY_2, KEY_1]);
  });

  it("computes state at the clock's time: active, expired exactly at expiresAt, revoked", async () => {
    const { listKeys, input, seed, seedKey } = setup();
    const id = await seed();
    seedKey(id, KEY_1, 1, { createdAt: new Date("2026-12-19T01:00:00Z") });
    seedKey(id, KEY_2, 2, { createdAt: new Date("2026-12-19T02:00:00Z"), expiresAt: T0 });
    seedKey(id, KEY_3, 3, {
      createdAt: new Date("2026-12-19T03:00:00Z"),
      expiresAt: new Date(T0.getTime() + 1),
    });
    seedKey(id, KEY_4, 4, {
      createdAt: new Date("2026-12-19T04:00:00Z"),
      expiresAt: new Date(T0.getTime() - 1000),
      revoked: true,
    });

    const result = await listKeys.execute(input(id));

    const states = Object.fromEntries(result.items.map((item) => [item.id, item.state]));
    expect(states).toStrictEqual({
      [KEY_1]: AgentKeyStates.ACTIVE,
      [KEY_2]: AgentKeyStates.EXPIRED,
      [KEY_3]: AgentKeyStates.ACTIVE,
      [KEY_4]: AgentKeyStates.REVOKED,
    });
  });

  it("returns the prefix, mode and revocation fields of each key", async () => {
    const { listKeys, input, seed, seedKey } = setup();
    const id = await seed();
    seedKey(id, KEY_1, 1, { revoked: true });

    const result = await listKeys.execute(input(id));

    expect(result.items[0]).toMatchObject({
      id: KEY_1,
      agentId: id,
      mode: AgentKeyModes.LIVE,
      keyPrefix: "vf_live_abcd",
      lastUsedAt: null,
      revokeReason: KeyRevokeReasons.COMPROMISED,
      state: AgentKeyStates.REVOKED,
    });
    expect(result.items[0]?.revokedAt).not.toBeNull();
  });

  it("never returns a hash or a secret", async () => {
    const { listKeys, input, seed, seedKey } = setup();
    const id = await seed();
    seedKey(id, KEY_1, 1);

    const result = await listKeys.execute(input(id));

    expect(result.items).toHaveLength(1);
    for (const item of result.items) {
      expect(item).not.toHaveProperty("hash");
      expect(item).not.toHaveProperty("keyHash");
      expect(item).not.toHaveProperty("secret");
    }
  });

  it("does not list another agent's keys", async () => {
    const { listKeys, input, seed, seedKey } = setup();
    const id = await seed();
    const otherId = await seed("other-bot");
    seedKey(id, KEY_1, 1);
    seedKey(otherId, KEY_2, 2);

    const result = await listKeys.execute(input(id));

    expect(result.items.map((item) => item.id)).toStrictEqual([KEY_1]);
    expect(result.totalItems).toBe(1);
  });

  it("answers the page info and an empty list has no pages", async () => {
    const { listKeys, input, seed, seedKey } = setup();
    const id = await seed();
    const emptyId = await seed("empty-bot");
    seedKey(id, KEY_1, 1, { createdAt: new Date("2026-12-18T10:00:00Z") });
    seedKey(id, KEY_2, 2, { createdAt: new Date("2026-12-19T10:00:00Z") });
    seedKey(id, KEY_3, 3, { createdAt: new Date("2026-12-19T11:00:00Z") });

    const second = await listKeys.execute({ ...input(id), page: 2, limit: 2 });
    const empty = await listKeys.execute(input(emptyId));

    expect(second.items.map((item) => item.id)).toStrictEqual([KEY_1]);
    expect(second.page).toBe(2);
    expect(second.limit).toBe(2);
    expect(second.totalItems).toBe(3);
    expect(second.totalPages).toBe(2);
    expect(empty.page).toBe(1);
    expect(empty.limit).toBe(50);
    expect(empty.totalItems).toBe(0);
    expect(empty.totalPages).toBe(0);
  });
});
