import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryAgentsStore } from "../../../../../test/fakes/agents/repositories/in-memory-agents-store.ts";
import { FakeAgentKeyHasher } from "../../../../../test/fakes/agents/services/fake-agent-key-hasher.ts";
import { FixedAgentKeySecretGenerator } from "../../../../../test/fakes/agents/services/fixed-agent-key-secret-generator.ts";
import { InMemoryAgentsTransaction } from "../../../../../test/fakes/agents/services/in-memory-agents-transaction.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { jsonText } from "../../../../../test/unit/json-text.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AgentKey } from "../../domain/entities/agent-key.entity.ts";
import { AgentEnvironments } from "../../domain/enums/agent-environment.enum.ts";
import { AgentKeyModes } from "../../domain/enums/agent-key-mode.enum.ts";
import { AgentKeyStates } from "../../domain/enums/agent-key-state.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { KeyRevokeReasons } from "../../domain/enums/key-revoke-reason.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import { AgentId } from "../../domain/value-objects/agent-id.value-object.ts";
import { AgentKeyHash } from "../../domain/value-objects/agent-key-hash.value-object.ts";
import { AgentKeyId } from "../../domain/value-objects/agent-key-id.value-object.ts";
import { AgentKeyPrefix } from "../../domain/value-objects/agent-key-prefix.value-object.ts";
import type { ICreateAgentKeyInput } from "../ports/use-cases/create-agent-key.use-case.port.ts";
import { CreateAgentKeyUseCase } from "./create-agent-key.use-case.ts";
import { CreateAgentUseCase } from "./create-agent.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const IP = "198.51.100.9";
const AGENT_NAME = "support-bot";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const KEY_1 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb1";
const KEY_2 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb2";
const KEY_3 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb3";

function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const generator = new FixedAgentKeySecretGenerator();
  const hasher = new FakeAgentKeyHasher();
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const createKey = new CreateAgentKeyUseCase({ transaction, generator, hasher, ids, clock });

  async function seed(): Promise<string> {
    const result = await createAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      name: AGENT_NAME,
      environment: AgentEnvironments.PRODUCTION,
    });
    return result.id;
  }

  function seedKey(
    agentId: string,
    keyId: string,
    hashByte: number,
    options: { expiresAt?: Date | null; revoked?: boolean } = {},
  ): void {
    const key = AgentKey.issue({
      id: AgentKeyId.create(keyId),
      workspaceId: WORKSPACE_ID,
      agentId: AgentId.create(agentId),
      mode: AgentKeyModes.LIVE,
      prefix: AgentKeyPrefix.create("vf_live_abcd"),
      expiresAt: options.expiresAt ?? null,
      now: new Date(T0.getTime() - 60 * 60 * 1000),
      createdBy: USER_ID,
    });
    if (options.revoked === true) {
      key.revoke(USER_ID, KeyRevokeReasons.OTHER, T0);
    }
    store.keys.push({ key, hash: AgentKeyHash.create(new Uint8Array(32).fill(hashByte)) });
  }

  function input(
    agentId: string,
    overrides: Partial<ICreateAgentKeyInput> = {},
  ): ICreateAgentKeyInput {
    return { workspaceId: WORKSPACE_ID, userId: USER_ID, ip: IP, agentId, ...overrides };
  }

  return { store, transaction, clock, ids, generator, hasher, createKey, seed, seedKey, input };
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

describe("CreateAgentKey: not found", () => {
  it("answers agentNotFound for a malformed id and does no I/O", async () => {
    const { createKey, input, store, transaction, generator } = setup();

    const error = await failureOf(createKey.execute(input("nope")));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
    expect(transaction.workspacesSeen).toStrictEqual([]);
    expect(generator.issued).toHaveLength(0);
    expect(store.isEmpty()).toBe(true);
  });

  it("answers agentNotFound for an unknown id", async () => {
    const { createKey, input, store } = setup();

    const error = await failureOf(createKey.execute(input(UNKNOWN_ID)));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
    expect(store.keys).toHaveLength(0);
  });

  it("fails with VF_NOT_FOUND for an agent of another workspace", async () => {
    const { createKey, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    const error = await failureOf(
      createKey.execute(input(id, { workspaceId: OTHER_WORKSPACE_ID })),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
    expect(store.keys).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});

describe("CreateAgentKey: refusals write nothing", () => {
  it("fails with VF_KEY_LIMIT when two keys are active and writes nothing", async () => {
    const { createKey, input, seed, seedKey, store } = setup();
    const id = await seed();
    seedKey(id, KEY_1, 1);
    seedKey(id, KEY_2, 2);
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const error = await failureOf(createKey.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.KEY_LIMIT);
    expect(error.message).toBe(AgentsErrors.keyLimitReached().message);
    expect(store.keys).toHaveLength(2);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("counts an expired key and a revoked key as inactive", async () => {
    const { createKey, input, seed, seedKey, store } = setup();
    const id = await seed();
    seedKey(id, KEY_1, 1, { expiresAt: new Date(T0.getTime() - 1000) });
    seedKey(id, KEY_2, 2, { revoked: true });
    seedKey(id, KEY_3, 3);

    const result = await createKey.execute(input(id));

    expect(result.state).toBe(AgentKeyStates.ACTIVE);
    expect(store.keys).toHaveLength(4);
  });

  it("fails with VF_CONFLICT for an archived agent", async () => {
    const { createKey, input, seed, store } = setup();
    const id = await seed();
    store.agents.get(id)?.archive(T0, USER_ID);

    const error = await failureOf(createKey.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(AgentsErrors.agentArchived().message);
    expect(store.keys).toHaveLength(0);
  });

  it("refuses an expiry in the past or more than 365 days ahead", async () => {
    const { createKey, input, seed, store, transaction, generator } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;
    transaction.workspacesSeen.length = 0;
    const invalidExpiries = [
      new Date(T0.getTime() - 1000),
      new Date(T0.getTime()),
      new Date(T0.getTime() + 365 * DAY_MS + 1000),
    ];

    for (const expiresAt of invalidExpiries) {
      const error = await failureOf(createKey.execute(input(id, { expiresAt })));

      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.message).toBe(AgentsErrors.keyExpiryInvalid().message);
    }
    expect(store.keys).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);
    expect(generator.issued).toHaveLength(0);
    expect(transaction.workspacesSeen).toStrictEqual([]);
  });

  it("accepts an expiry exactly 365 days ahead", async () => {
    const { createKey, input, seed } = setup();
    const id = await seed();
    const expiresAt = new Date(T0.getTime() + 365 * DAY_MS);

    const result = await createKey.execute(input(id, { expiresAt }));

    expect(result.expiresAt).toStrictEqual(expiresAt);
  });

  it("fails with VF_INTERNAL and writes nothing when the generator output is malformed", async () => {
    const { createKey, input, seed, store, generator } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;
    generator.returnNext("short");

    const error = await failureOf(createKey.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.INTERNAL);
    expect(store.keys).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });

  it("rolls the insert back when the outbox write fails", async () => {
    const { createKey, input, seed, store, transaction } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(createKey.execute(input(id))).rejects.toThrow("outbox down");

    expect(store.keys).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });
});

describe("CreateAgentKey: success", () => {
  it("runs one scoped transaction and locks the agent row", async () => {
    const { createKey, input, seed, transaction } = setup();
    const id = await seed();
    transaction.workspacesSeen.length = 0;

    await createKey.execute(input(id));

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
    expect(transaction.repositories.agents.lockedIds).toContain(id);
  });

  it("defaults to a live key made of vf_live_ and the 43 generated characters", async () => {
    const { createKey, input, seed, generator } = setup();
    const id = await seed();

    const result = await createKey.execute(input(id));

    const random = generator.issued[0];
    expect(random).toHaveLength(43);
    expect(result.mode).toBe(AgentKeyModes.LIVE);
    expect(result.secret.reveal()).toBe(`vf_live_${random ?? ""}`);
    expect(result.secret.reveal()).toHaveLength(51);
  });

  it("makes a vf_test_ key for the test mode", async () => {
    const { createKey, input, seed, generator } = setup();
    const id = await seed();

    const result = await createKey.execute(input(id, { mode: AgentKeyModes.TEST }));

    expect(result.mode).toBe(AgentKeyModes.TEST);
    expect(result.secret.reveal()).toBe(`vf_test_${generator.issued[0] ?? ""}`);
    expect(result.keyPrefix).toBe(result.secret.reveal().slice(0, 12));
  });

  it("stores only the hash and the prefix; no stored field holds the secret after the prefix", async () => {
    const { createKey, input, seed, store, generator } = setup();
    const id = await seed();

    const result = await createKey.execute(input(id));

    const random = generator.issued[0] ?? "";
    const fullKey = result.secret.reveal();
    expect(store.keys).toHaveLength(1);
    const stored = store.keys[0];
    expect(stored?.hash.bytes()).toStrictEqual(FakeAgentKeyHasher.expected(fullKey));
    expect(stored?.key.prefix.value).toBe(fullKey.slice(0, 12));
    const storedFields = JSON.stringify(
      store.keys.map((entry) => ({
        id: entry.key.id.value,
        prefix: entry.key.prefix.value,
        mode: entry.key.mode,
        agentId: entry.key.agentId.value,
        createdBy: entry.key.createdBy?.value,
      })),
    );
    expect(storedFields).not.toContain(random.slice(4));
    expect(jsonText(store.configChanges)).not.toContain(random.slice(4));
  });

  it("hashes exactly the full key, once", async () => {
    const { createKey, input, seed, hasher } = setup();
    const id = await seed();

    const result = await createKey.execute(input(id));

    expect(hasher.hashedKeys).toStrictEqual([result.secret.reveal()]);
  });

  it("generates and hashes the key before the transaction opens", async () => {
    const { createKey, input, seed, transaction, hasher } = setup();
    const id = await seed();
    let openDuringHashing: boolean | null = null;
    const originalHash = hasher.hash.bind(hasher);
    hasher.hash = (fullKey) => {
      openDuringHashing = transaction.isOpen;
      return originalHash(fullKey);
    };

    await createKey.execute(input(id));

    expect(openDuringHashing).toBe(false);
  });

  it("returns the summary of an active key with the caller's expiry", async () => {
    const { createKey, input, seed, ids } = setup();
    const id = await seed();
    const expiresAt = new Date(T0.getTime() + 30 * DAY_MS);

    const result = await createKey.execute(input(id, { expiresAt }));

    expect(result.id).toBe(ids.issued.at(-1));
    expect(result.agentId).toBe(id);
    expect(result.state).toBe(AgentKeyStates.ACTIVE);
    expect(result.expiresAt).toStrictEqual(expiresAt);
    expect(result.lastUsedAt).toBeNull();
    expect(result.revokedAt).toBeNull();
    expect(result.revokeReason).toBeNull();
    expect(result.createdAt).toStrictEqual(T0);
  });

  it("returns the secret once as SecretText", async () => {
    const { createKey, input, seed } = setup();
    const id = await seed();

    const result = await createKey.execute(input(id));

    expect(result.secret.reveal()).toMatch(/^vf_live_[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(result.secret)).toBe('"[redacted]"');
    expect(String(result.secret)).toBe("[redacted]");
    expect(JSON.stringify(result)).not.toContain(result.secret.reveal());
  });

  it("records key.created with ids only (no prefix, no hash)", async () => {
    const { createKey, input, seed, store, ids } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    const result = await createKey.execute(input(id));

    expect(store.configChanges).toHaveLength(eventsBefore + 1);
    const event = store.configChanges[eventsBefore];
    expect(event?.eventType).toBe(ConfigChangeEventTypes.KEY_CREATED);
    expect(event?.entityType).toBe(ConfigChangeEntityTypes.AGENT_KEY);
    expect(event?.entityId).toBe(ids.issued.at(-1));
    expect(event?.entityNameAtEvent).toBe(AGENT_NAME);
    expect(event?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(event?.actorUserId?.value).toBe(USER_ID.value);
    expect(event?.actorIp).toBe(IP);
    expect(event?.changedFields).toStrictEqual([]);
    expect(event?.occurredAt).toStrictEqual(T0);
    const text = jsonText(store.configChanges.slice(eventsBefore));
    expect(text).not.toContain(result.keyPrefix);
    expect(text).not.toContain("vf_live_");
  });
});

describe("CreateAgentKey: publication request", () => {
  it("requests one key_created publication and puts its version in the event", async () => {
    const { createKey, input, seed, store } = setup();
    const id = await seed();
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await createKey.execute(input(id));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.KEY_CREATED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("stores no key and records no event when the publication request fails", async () => {
    const { createKey, input, seed, store, transaction } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(createKey.execute(input(id))).rejects.toThrow("publication down");

    expect(store.keys).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
