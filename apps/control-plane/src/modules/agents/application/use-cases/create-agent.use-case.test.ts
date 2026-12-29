import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryAgentsStore } from "../../../../../test/fakes/agents/repositories/in-memory-agents-store.ts";
import { InMemoryAgentsTransaction } from "../../../../../test/fakes/agents/services/in-memory-agents-transaction.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { jsonText } from "../../../../../test/unit/json-text.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AgentEnvironments } from "../../domain/enums/agent-environment.enum.ts";
import { AgentStatuses } from "../../domain/enums/agent-status.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import type { ICreateAgentInput } from "../ports/use-cases/create-agent.use-case.port.ts";
import { CreateAgentUseCase } from "./create-agent.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const IP = "198.51.100.9";
const DESCRIPTION = "Answers tickets for the billing team";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });

  function input(overrides: Partial<ICreateAgentInput> = {}): ICreateAgentInput {
    return {
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      name: "support-bot",
      environment: AgentEnvironments.PRODUCTION,
      ...overrides,
    };
  }

  return { store, transaction, clock, ids, createAgent, input };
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

describe("CreateAgent: refusals write nothing", () => {
  it("CreateAgent passes the repository's name-taken error through as VF_CONFLICT", async () => {
    const { createAgent, input, store } = setup();
    await createAgent.execute(input());
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const error = await failureOf(createAgent.execute(input()));

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(AgentsErrors.agentNameTaken().message);
    expect(store.agents.size).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("allows the same name in another workspace", async () => {
    const { createAgent, input, store } = setup();
    await createAgent.execute(input());

    await createAgent.execute(input({ workspaceId: OTHER_WORKSPACE_ID }));

    expect(store.agents.size).toBe(2);
  });

  it("allows the name of an archived agent again", async () => {
    const { createAgent, input, store } = setup();
    const first = await createAgent.execute(input());
    store.agents.get(first.id)?.archive(T0, USER_ID);

    const second = await createAgent.execute(input());

    expect(second.id).not.toBe(first.id);
  });

  it.each(["a", "Bad Name", "UPPER", "x".repeat(51), "under_score", ""])(
    "refuses the name %j with VF_VALIDATION_FAILED and writes nothing",
    async (name) => {
      const { createAgent, input, store, transaction } = setup();

      const error = await failureOf(createAgent.execute(input({ name })));

      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.message).toBe(AgentsErrors.nameInvalid().message);
      expect(store.isEmpty()).toBe(true);
      expect(transaction.repositories.agents.calls).toBe(0);
    },
  );

  it("refuses a description over 500 characters and writes nothing", async () => {
    const { createAgent, input, store } = setup();

    const error = await failureOf(createAgent.execute(input({ description: "d".repeat(501) })));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details?.[0]?.field).toBe("description");
    expect(store.isEmpty()).toBe(true);
  });

  it.each([
    ["maxIdenticalCalls", { maxIdenticalCalls: 1 }],
    ["loopWindowSeconds", { loopWindowSeconds: 9 }],
    ["maxCallsPerMinute", { maxCallsPerMinute: 0 }],
    ["dailyBudgetMicros", { dailyBudgetMicros: -1 }],
    ["maxCallsPerDay", { maxCallsPerDay: 1.5 }],
  ])("refuses an out-of-range %s and writes nothing", async (field, limits) => {
    const { createAgent, input, store } = setup();

    const error = await failureOf(createAgent.execute(input(limits)));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details?.[0]?.field).toBe(field);
    expect(store.isEmpty()).toBe(true);
  });

  it("rolls the agent back when recording the event fails", async () => {
    const { createAgent, input, store, transaction } = setup();
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(createAgent.execute(input())).rejects.toThrow("outbox down");

    expect(store.isEmpty()).toBe(true);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });
});

describe("CreateAgent: success", () => {
  it("runs one transaction scoped to the workspace and the acting user", async () => {
    const { createAgent, input, transaction } = setup();

    await createAgent.execute(input());

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
  });

  it("stores an active agent at version 1 with a new id and the clock's time", async () => {
    const { createAgent, input, store, ids } = setup();

    const result = await createAgent.execute(input({ description: DESCRIPTION }));

    expect(result.id).toBe(ids.issued[0]);
    expect(result.name).toBe("support-bot");
    expect(result.description).toBe(DESCRIPTION);
    expect(result.environment).toBe(AgentEnvironments.PRODUCTION);
    expect(result.status).toBe(AgentStatuses.ACTIVE);
    expect(result.version).toBe(1);
    expect(result.archivedAt).toBeNull();
    expect(result.createdAt).toStrictEqual(T0);
    expect(result.updatedAt).toStrictEqual(T0);
    const stored = store.agents.get(result.id);
    expect(stored?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(stored?.createdBy?.value).toBe(USER_ID.value);
  });

  it("defaults the description to empty and the limits to the agent defaults", async () => {
    const { createAgent, input } = setup();

    const result = await createAgent.execute(input());

    expect(result.description).toBe("");
    expect(result.dailyBudgetMicros).toBeNull();
    expect(result.sessionBudgetMicros).toBeNull();
    expect(result.maxIdenticalCalls).toBe(3);
    expect(result.loopWindowSeconds).toBe(120);
    expect(result.maxCallsPerMinute).toBe(600);
    expect(result.maxCallsPerDay).toBeNull();
  });

  it("keeps the limits that were given", async () => {
    const { createAgent, input } = setup();

    const result = await createAgent.execute(
      input({
        dailyBudgetMicros: 5_000_000,
        sessionBudgetMicros: 1_000_000,
        maxIdenticalCalls: 5,
        loopWindowSeconds: 60,
        maxCallsPerMinute: 100,
        maxCallsPerDay: 2000,
      }),
    );

    expect(result.dailyBudgetMicros).toBe(5_000_000);
    expect(result.sessionBudgetMicros).toBe(1_000_000);
    expect(result.maxIdenticalCalls).toBe(5);
    expect(result.loopWindowSeconds).toBe(60);
    expect(result.maxCallsPerMinute).toBe(100);
    expect(result.maxCallsPerDay).toBe(2000);
  });

  it("records agent.created with the agent id and name, no fields and no description", async () => {
    const { createAgent, input, store } = setup();

    const result = await createAgent.execute(input({ description: DESCRIPTION }));

    expect(store.configChanges).toHaveLength(1);
    const change = store.configChanges[0];
    expect(change?.eventType).toBe(ConfigChangeEventTypes.AGENT_CREATED);
    expect(change?.entityType).toBe(ConfigChangeEntityTypes.AGENT);
    expect(change?.entityId).toBe(result.id);
    expect(change?.entityNameAtEvent).toBe("support-bot");
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.actorUserId?.value).toBe(USER_ID.value);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toStrictEqual([]);
    expect(change?.occurredAt).toStrictEqual(T0);
    expect(jsonText(change)).not.toContain(DESCRIPTION);
  });
});

describe("CreateAgent: publication request", () => {
  it("requests one agent_changed publication and puts its version in the event", async () => {
    const { createAgent, input, store } = setup();
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await createAgent.execute(input());

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.AGENT_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("rolls the agent back and records no event when the publication request fails", async () => {
    const { createAgent, input, store, transaction } = setup();
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(createAgent.execute(input())).rejects.toThrow("publication down");

    expect(store.isEmpty()).toBe(true);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
