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
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { KeyRevokeReasons } from "../../domain/enums/key-revoke-reason.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import { AgentId } from "../../domain/value-objects/agent-id.value-object.ts";
import { AgentKeyHash } from "../../domain/value-objects/agent-key-hash.value-object.ts";
import { AgentKeyId } from "../../domain/value-objects/agent-key-id.value-object.ts";
import { AgentKeyPrefix } from "../../domain/value-objects/agent-key-prefix.value-object.ts";
import type { IArchiveAgentInput } from "../ports/use-cases/archive-agent.use-case.port.ts";
import { ArchiveAgentUseCase } from "./archive-agent.use-case.ts";
import { CreateAgentUseCase } from "./create-agent.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const T1 = new Date("2026-12-20T11:00:00Z");
const IP = "198.51.100.9";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const ARCHIVER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f78");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const KEY_1 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb1";
const KEY_2 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb2";
const KEY_3 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb3";
const KEY_4 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fb4";

function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const archiveAgent = new ArchiveAgentUseCase({ transaction, clock });

  async function seed(): Promise<string> {
    const result = await createAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      name: "support-bot",
      description: "Answers tickets",
      environment: AgentEnvironments.PRODUCTION,
    });
    return result.id;
  }

  function issueKey(
    agentId: string,
    keyId: string,
    options: { expiresAt?: Date | null; hashByte?: number } = {},
  ): AgentKey {
    const key = AgentKey.issue({
      id: AgentKeyId.create(keyId),
      workspaceId: WORKSPACE_ID,
      agentId: AgentId.create(agentId),
      mode: AgentKeyModes.LIVE,
      prefix: AgentKeyPrefix.create("vf_live_abcd"),
      expiresAt: options.expiresAt ?? null,
      now: T0,
      createdBy: USER_ID,
    });
    store.keys.push({
      key,
      hash: AgentKeyHash.create(new Uint8Array(32).fill(options.hashByte ?? 1)),
    });
    return key;
  }

  function keyById(keyId: string): AgentKey | undefined {
    return store.keys.find((stored) => stored.key.id.value === keyId)?.key;
  }

  function input(agentId: string): IArchiveAgentInput {
    return { workspaceId: WORKSPACE_ID, userId: ARCHIVER_ID, ip: IP, agentId };
  }

  return { store, transaction, clock, archiveAgent, seed, issueKey, keyById, input };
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

describe("ArchiveAgent: not found", () => {
  it("answers agentNotFound for a malformed id", async () => {
    const { archiveAgent, input } = setup();

    const error = await failureOf(archiveAgent.execute(input("nope")));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
  });

  it("answers agentNotFound for an unknown id", async () => {
    const { archiveAgent, input } = setup();

    const error = await failureOf(archiveAgent.execute(input(UNKNOWN_ID)));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
  });

  it("answers the same agentNotFound for another workspace's agent and revokes nothing", async () => {
    const { archiveAgent, input, seed, issueKey, keyById, store } = setup();
    const id = await seed();
    issueKey(id, KEY_1);
    const eventsBefore = store.configChanges.length;

    const error = await failureOf(
      archiveAgent.execute({ ...input(id), workspaceId: OTHER_WORKSPACE_ID }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
    expect(store.agents.get(id)?.isArchived()).toBe(false);
    expect(keyById(KEY_1)?.revokedAt).toBeNull();
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});

describe("ArchiveAgent: refusals change nothing", () => {
  it("fails with VF_CONFLICT when already archived", async () => {
    const { archiveAgent, input, seed, store } = setup();
    const id = await seed();
    store.agents.get(id)?.archive(T0, USER_ID);
    const versionBefore = store.agents.get(id)?.version;
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const error = await failureOf(archiveAgent.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(AgentsErrors.agentArchived().message);
    expect(store.agents.get(id)?.version).toBe(versionBefore);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("rolls back everything when the outbox write fails", async () => {
    const { archiveAgent, input, seed, issueKey, keyById, store, transaction } = setup();
    const id = await seed();
    issueKey(id, KEY_1);
    issueKey(id, KEY_2, { hashByte: 2 });
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(archiveAgent.execute(input(id))).rejects.toThrow("outbox down");

    expect(store.agents.get(id)?.isArchived()).toBe(false);
    expect(store.agents.get(id)?.version).toBe(1);
    expect(keyById(KEY_1)?.revokedAt).toBeNull();
    expect(keyById(KEY_2)?.revokedAt).toBeNull();
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });

  it("rolls the archive back when revoking a key fails", async () => {
    const { archiveAgent, input, seed, issueKey, store, transaction } = setup();
    const id = await seed();
    issueKey(id, KEY_1);
    const eventsBefore = store.configChanges.length;
    transaction.repositories.keys.failWith(new Error("keys down"));

    await expect(archiveAgent.execute(input(id))).rejects.toThrow("keys down");

    expect(store.agents.get(id)?.isArchived()).toBe(false);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});

describe("ArchiveAgent: success", () => {
  it("runs one scoped transaction and locks the agent row", async () => {
    const { archiveAgent, input, seed, transaction } = setup();
    const id = await seed();
    transaction.workspacesSeen.length = 0;

    await archiveAgent.execute(input(id));

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(ARCHIVER_ID.value);
    expect(transaction.repositories.agents.lockedIds).toContain(id);
  });

  it("sets archivedAt to the clock's time, bumps the version and returns the summary", async () => {
    const { archiveAgent, input, seed, store, clock } = setup();
    const id = await seed();
    clock.advanceSeconds(3600);

    const result = await archiveAgent.execute(input(id));

    expect(result.id).toBe(id);
    expect(result.archivedAt).toStrictEqual(T1);
    expect(result.version).toBe(2);
    expect(store.agents.get(id)?.archivedAt).toStrictEqual(T1);
    expect(store.agents.get(id)?.updatedBy?.value).toBe(ARCHIVER_ID.value);
  });

  it("archives an agent that has no keys and records only agent.archived", async () => {
    const { archiveAgent, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    await archiveAgent.execute(input(id));

    expect(store.configChanges).toHaveLength(eventsBefore + 1);
    expect(store.configChanges[eventsBefore]?.eventType).toBe(
      ConfigChangeEventTypes.AGENT_ARCHIVED,
    );
  });

  it("revokes every active key and records agent.archived plus one key.revoked each, in one transaction", async () => {
    const { archiveAgent, input, seed, issueKey, keyById, store, transaction, clock } = setup();
    const id = await seed();
    issueKey(id, KEY_1, { hashByte: 1 });
    issueKey(id, KEY_2, { hashByte: 2 });
    const eventsBefore = store.configChanges.length;
    transaction.workspacesSeen.length = 0;
    clock.advanceSeconds(3600);

    await archiveAgent.execute(input(id));

    expect(transaction.workspacesSeen).toHaveLength(1);
    for (const keyId of [KEY_1, KEY_2]) {
      expect(keyById(keyId)?.revokedAt).toStrictEqual(T1);
      expect(keyById(keyId)?.revokedBy?.value).toBe(ARCHIVER_ID.value);
      expect(keyById(keyId)?.revokeReason).toBe(KeyRevokeReasons.OTHER);
    }
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.eventType)).toStrictEqual([
      ConfigChangeEventTypes.AGENT_ARCHIVED,
      ConfigChangeEventTypes.KEY_REVOKED,
      ConfigChangeEventTypes.KEY_REVOKED,
    ]);
    expect(events[0]?.entityType).toBe(ConfigChangeEntityTypes.AGENT);
    expect(events[0]?.entityId).toBe(id);
    expect(
      events
        .slice(1)
        .map((event) => event.entityId)
        .sort(),
    ).toStrictEqual([KEY_1, KEY_2]);
    for (const event of events.slice(1)) {
      expect(event.entityType).toBe(ConfigChangeEntityTypes.AGENT_KEY);
    }
  });

  it("records every event with the agent's name, the caller, the ip and the clock's time", async () => {
    const { archiveAgent, input, seed, issueKey, store, clock } = setup();
    const id = await seed();
    issueKey(id, KEY_1);
    const eventsBefore = store.configChanges.length;
    clock.advanceSeconds(3600);

    await archiveAgent.execute(input(id));

    const events = store.configChanges.slice(eventsBefore);
    expect(events).toHaveLength(2);
    for (const event of events) {
      expect(event.entityNameAtEvent).toBe("support-bot");
      expect(event.workspaceId.equals(WORKSPACE_ID)).toBe(true);
      expect(event.actorUserId?.value).toBe(ARCHIVER_ID.value);
      expect(event.actorIp).toBe(IP);
      expect(event.changedFields).toStrictEqual([]);
      expect(event.occurredAt).toStrictEqual(T1);
    }
  });

  it("leaves already revoked and expired keys alone and records no event for them", async () => {
    const { input, seed, issueKey, keyById, store } = setup();
    const id = await seed();
    issueKey(id, KEY_1, { hashByte: 1 });
    const revoked = issueKey(id, KEY_2, { hashByte: 2 });
    revoked.revoke(USER_ID, KeyRevokeReasons.COMPROMISED, T0);
    issueKey(id, KEY_3, { hashByte: 3, expiresAt: new Date("2026-12-20T10:30:00Z") });
    issueKey(id, KEY_4, { hashByte: 4 });
    const eventsBefore = store.configChanges.length;
    const clock = new FixedClock(T1);
    const lateArchive = new ArchiveAgentUseCase({
      transaction: new InMemoryAgentsTransaction(store),
      clock,
    });

    await lateArchive.execute(input(id));

    expect(keyById(KEY_2)?.revokedBy?.value).toBe(USER_ID.value);
    expect(keyById(KEY_2)?.revokeReason).toBe(KeyRevokeReasons.COMPROMISED);
    expect(keyById(KEY_3)?.revokedAt).toBeNull();
    expect(keyById(KEY_1)?.revokeReason).toBe(KeyRevokeReasons.OTHER);
    expect(keyById(KEY_4)?.revokeReason).toBe(KeyRevokeReasons.OTHER);
    const events = store.configChanges.slice(eventsBefore);
    const revokedIds = events
      .filter((event) => event.eventType === ConfigChangeEventTypes.KEY_REVOKED)
      .map((event) => event.entityId)
      .sort();
    expect(revokedIds).toStrictEqual([KEY_1, KEY_4]);
  });

  it("does not touch the keys of another agent", async () => {
    const { archiveAgent, input, seed, issueKey, keyById, store } = setup();
    const id = await seed();
    const otherAgentId = "0193a5e0-0000-7000-8000-0000000000ff";
    issueKey(id, KEY_1);
    issueKey(otherAgentId, KEY_2, { hashByte: 2 });
    const eventsBefore = store.configChanges.length;

    await archiveAgent.execute(input(id));

    expect(keyById(KEY_1)?.revokedAt).not.toBeNull();
    expect(keyById(KEY_2)?.revokedAt).toBeNull();
    expect(store.configChanges).toHaveLength(eventsBefore + 2);
  });

  it("never puts a key prefix, hash or description in an event", async () => {
    const { archiveAgent, input, seed, issueKey, store } = setup();
    const id = await seed();
    issueKey(id, KEY_1);

    await archiveAgent.execute(input(id));

    const text = jsonText(store.configChanges);
    expect(text).not.toContain("vf_live_");
    expect(text).not.toContain("Answers tickets");
  });
});

describe("ArchiveAgent: publication request", () => {
  it("requests one agent_changed publication and puts its version in the event", async () => {
    const { archiveAgent, input, seed, store } = setup();
    const id = await seed();
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await archiveAgent.execute(input(id));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.AGENT_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("requests one publication for the agent and two keys, one version in all three events", async () => {
    const { archiveAgent, input, seed, issueKey, store } = setup();
    const id = await seed();
    issueKey(id, KEY_1);
    issueKey(id, KEY_2, { hashByte: 2 });
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await archiveAgent.execute(input(id));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.AGENT_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n, 42n, 42n]);
  });

  it("rolls back the archive and the revocations when the publication request fails", async () => {
    const { archiveAgent, input, seed, issueKey, keyById, store, transaction } = setup();
    const id = await seed();
    issueKey(id, KEY_1);
    issueKey(id, KEY_2, { hashByte: 2 });
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(archiveAgent.execute(input(id))).rejects.toThrow("publication down");

    expect(store.agents.get(id)?.isArchived()).toBe(false);
    expect(store.agents.get(id)?.version).toBe(1);
    expect(keyById(KEY_1)?.revokedAt).toBeNull();
    expect(keyById(KEY_2)?.revokedAt).toBeNull();
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
