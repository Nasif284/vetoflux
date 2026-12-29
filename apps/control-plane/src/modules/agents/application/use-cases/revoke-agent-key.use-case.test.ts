import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryAgentsStore } from "../../../../../test/fakes/agents/repositories/in-memory-agents-store.ts";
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
import type { IRevokeAgentKeyInput } from "../ports/use-cases/revoke-agent-key.use-case.port.ts";
import { CreateAgentUseCase } from "./create-agent.use-case.ts";
import { RevokeAgentKeyUseCase } from "./revoke-agent-key.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const T1 = new Date("2026-12-20T11:00:00Z");
const IP = "198.51.100.9";
const AGENT_NAME = "support-bot";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const REVOKER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f78");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const KEY_1 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb1";
const KEY_2 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb2";

function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const revokeKey = new RevokeAgentKeyUseCase({ transaction, clock });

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
    expiresAt: Date | null = null,
  ): AgentKey {
    const key = AgentKey.issue({
      id: AgentKeyId.create(keyId),
      workspaceId: WORKSPACE_ID,
      agentId: AgentId.create(agentId),
      mode: AgentKeyModes.LIVE,
      prefix: AgentKeyPrefix.create("vf_live_abcd"),
      expiresAt,
      now: T0,
      createdBy: USER_ID,
    });
    store.keys.push({ key, hash: AgentKeyHash.create(new Uint8Array(32).fill(hashByte)) });
    return key;
  }

  function keyById(keyId: string): AgentKey | undefined {
    return store.keys.find((stored) => stored.key.id.value === keyId)?.key;
  }

  function input(
    keyId: string,
    overrides: Partial<IRevokeAgentKeyInput> = {},
  ): IRevokeAgentKeyInput {
    return { workspaceId: WORKSPACE_ID, userId: REVOKER_ID, ip: IP, keyId, ...overrides };
  }

  return { store, transaction, clock, revokeKey, seed, seedKey, keyById, input };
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

describe("RevokeAgentKey: not found", () => {
  it("answers keyNotFound for a malformed id and does no I/O", async () => {
    const { revokeKey, input, transaction } = setup();

    const error = await failureOf(revokeKey.execute(input("nope")));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.keyNotFound().message);
    expect(transaction.workspacesSeen).toStrictEqual([]);
  });

  it("answers keyNotFound for an unknown id", async () => {
    const { revokeKey, input, store } = setup();

    const error = await failureOf(revokeKey.execute(input(UNKNOWN_ID)));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.keyNotFound().message);
    expect(store.configChanges).toHaveLength(0);
  });

  it("fails with VF_NOT_FOUND for another workspace's key and revokes nothing", async () => {
    const { revokeKey, input, seed, seedKey, keyById, store } = setup();
    seedKey(await seed(), KEY_1, 1);
    const eventsBefore = store.configChanges.length;

    const error = await failureOf(
      revokeKey.execute(input(KEY_1, { workspaceId: OTHER_WORKSPACE_ID })),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.keyNotFound().message);
    expect(keyById(KEY_1)?.revokedAt).toBeNull();
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});

describe("RevokeAgentKey: refusals change nothing", () => {
  it("fails with VF_CONFLICT for a revoked key", async () => {
    const { revokeKey, input, seed, seedKey, keyById, store } = setup();
    const key = seedKey(await seed(), KEY_1, 1);
    key.revoke(USER_ID, KeyRevokeReasons.COMPROMISED, T0);
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const error = await failureOf(revokeKey.execute(input(KEY_1)));

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(AgentsErrors.keyAlreadyRevoked().message);
    expect(keyById(KEY_1)?.revokedBy?.value).toBe(USER_ID.value);
    expect(keyById(KEY_1)?.revokeReason).toBe(KeyRevokeReasons.COMPROMISED);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("rolls the revocation back when the outbox write fails", async () => {
    const { revokeKey, input, seed, seedKey, keyById, store, transaction } = setup();
    seedKey(await seed(), KEY_1, 1);
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(revokeKey.execute(input(KEY_1))).rejects.toThrow("outbox down");

    expect(keyById(KEY_1)?.revokedAt).toBeNull();
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });
});

describe("RevokeAgentKey: success", () => {
  it("runs one scoped transaction with the acting user", async () => {
    const { revokeKey, input, seed, seedKey, transaction } = setup();
    seedKey(await seed(), KEY_1, 1);
    transaction.workspacesSeen.length = 0;

    await revokeKey.execute(input(KEY_1));

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(REVOKER_ID.value);
  });

  it("sets revoked_by to the caller and records key.revoked", async () => {
    const { revokeKey, input, seed, seedKey, keyById, store, clock } = setup();
    seedKey(await seed(), KEY_1, 1);
    const eventsBefore = store.configChanges.length;
    clock.advanceSeconds(3600);

    const result = await revokeKey.execute(input(KEY_1));

    expect(keyById(KEY_1)?.revokedBy?.value).toBe(REVOKER_ID.value);
    expect(keyById(KEY_1)?.revokedAt).toStrictEqual(T1);
    expect(result.revokedAt).toStrictEqual(T1);
    expect(result.state).toBe(AgentKeyStates.REVOKED);
    expect(store.configChanges).toHaveLength(eventsBefore + 1);
    const event = store.configChanges[eventsBefore];
    expect(event?.eventType).toBe(ConfigChangeEventTypes.KEY_REVOKED);
    expect(event?.entityType).toBe(ConfigChangeEntityTypes.AGENT_KEY);
    expect(event?.entityId).toBe(KEY_1);
    expect(event?.entityNameAtEvent).toBe(AGENT_NAME);
    expect(event?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(event?.actorUserId?.value).toBe(REVOKER_ID.value);
    expect(event?.actorIp).toBe(IP);
    expect(event?.changedFields).toStrictEqual([]);
    expect(event?.occurredAt).toStrictEqual(T1);
  });

  it("defaults the reason to other", async () => {
    const { revokeKey, input, seed, seedKey, keyById } = setup();
    seedKey(await seed(), KEY_1, 1);

    const result = await revokeKey.execute(input(KEY_1));

    expect(result.revokeReason).toBe(KeyRevokeReasons.OTHER);
    expect(keyById(KEY_1)?.revokeReason).toBe(KeyRevokeReasons.OTHER);
  });

  it("keeps the reason the caller gave", async () => {
    const { revokeKey, input, seed, seedKey, keyById } = setup();
    seedKey(await seed(), KEY_1, 1);

    const result = await revokeKey.execute(input(KEY_1, { reason: KeyRevokeReasons.COMPROMISED }));

    expect(result.revokeReason).toBe(KeyRevokeReasons.COMPROMISED);
    expect(keyById(KEY_1)?.revokeReason).toBe(KeyRevokeReasons.COMPROMISED);
  });

  it("returns the summary with the prefix but no hash or secret", async () => {
    const { revokeKey, input, seed, seedKey } = setup();
    const agentId = await seed();
    seedKey(agentId, KEY_1, 1);

    const result = await revokeKey.execute(input(KEY_1));

    expect(result).toMatchObject({ id: KEY_1, agentId, keyPrefix: "vf_live_abcd" });
    expect(result).not.toHaveProperty("hash");
    expect(result).not.toHaveProperty("secret");
  });

  it("can revoke an expired key", async () => {
    const { revokeKey, input, seed, seedKey, keyById, clock } = setup();
    seedKey(await seed(), KEY_1, 1, new Date(T0.getTime() + 1000));
    clock.advanceSeconds(3600);

    const result = await revokeKey.execute(input(KEY_1));

    expect(keyById(KEY_1)?.revokedAt).toStrictEqual(T1);
    expect(result.state).toBe(AgentKeyStates.REVOKED);
  });

  it("leaves the agent's other keys alone", async () => {
    const { revokeKey, input, seed, seedKey, keyById } = setup();
    const agentId = await seed();
    seedKey(agentId, KEY_1, 1);
    seedKey(agentId, KEY_2, 2);

    await revokeKey.execute(input(KEY_1));

    expect(keyById(KEY_2)?.revokedAt).toBeNull();
  });

  it("never puts a key prefix or hash in the event", async () => {
    const { revokeKey, input, seed, seedKey, store } = setup();
    seedKey(await seed(), KEY_1, 1);

    await revokeKey.execute(input(KEY_1));

    const text = jsonText(store.configChanges);
    expect(text).not.toContain("vf_live_");
    expect(text).not.toContain("abcd");
  });
});

describe("RevokeAgentKey: publication request", () => {
  it("requests one key_revoked publication and puts its version in the event", async () => {
    const { revokeKey, input, seed, seedKey, store } = setup();
    seedKey(await seed(), KEY_1, 1);
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await revokeKey.execute(input(KEY_1));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.KEY_REVOKED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("rolls the revocation back and records no event when the publication request fails", async () => {
    const { revokeKey, input, seed, seedKey, keyById, store, transaction } = setup();
    seedKey(await seed(), KEY_1, 1);
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(revokeKey.execute(input(KEY_1))).rejects.toThrow("publication down");

    expect(keyById(KEY_1)?.revokedAt).toBeNull();
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
