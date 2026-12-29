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
import type { IUpdateAgentInput } from "../ports/use-cases/update-agent.use-case.port.ts";
import { CreateAgentUseCase } from "./create-agent.use-case.ts";
import { UpdateAgentUseCase } from "./update-agent.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const T1 = new Date("2026-12-20T11:00:00Z");
const IP = "198.51.100.9";
const DESCRIPTION = "Answers tickets for the billing team";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const EDITOR_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f78");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";

function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const updateAgent = new UpdateAgentUseCase({ transaction, clock });

  async function seed(overrides: { dailyBudgetMicros?: number } = {}): Promise<string> {
    const result = await createAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      name: "support-bot",
      description: DESCRIPTION,
      environment: AgentEnvironments.PRODUCTION,
      ...overrides,
    });
    return result.id;
  }

  function input(agentId: string, patch: Partial<IUpdateAgentInput> = {}): IUpdateAgentInput {
    return {
      workspaceId: WORKSPACE_ID,
      userId: EDITOR_ID,
      ip: IP,
      agentId,
      version: 1,
      ...patch,
    };
  }

  return { store, transaction, clock, updateAgent, seed, input };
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

describe("UpdateAgent: not found", () => {
  it("answers agentNotFound for a malformed id", async () => {
    const { updateAgent, input } = setup();

    const error = await failureOf(
      updateAgent.execute(input("nope", { status: AgentStatuses.PAUSED })),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
  });

  it("answers agentNotFound for an unknown id", async () => {
    const { updateAgent, input } = setup();

    const error = await failureOf(
      updateAgent.execute(input(UNKNOWN_ID, { status: AgentStatuses.PAUSED })),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
  });

  it("answers the same agentNotFound for another workspace's agent and changes nothing", async () => {
    const { updateAgent, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    const error = await failureOf(
      updateAgent.execute({
        ...input(id, { status: AgentStatuses.PAUSED }),
        workspaceId: OTHER_WORKSPACE_ID,
      }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
    expect(store.agents.get(id)?.status).toBe(AgentStatuses.ACTIVE);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});

describe("UpdateAgent: refusals change nothing", () => {
  it("UpdateAgent fails with VF_VERSION_CONFLICT on a stale version and changes nothing", async () => {
    const { updateAgent, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const error = await failureOf(
      updateAgent.execute(input(id, { version: 2, status: AgentStatuses.PAUSED })),
    );

    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    expect(error.message).toBe(AgentsErrors.versionConflict().message);
    expect(store.agents.get(id)?.status).toBe(AgentStatuses.ACTIVE);
    expect(store.agents.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("UpdateAgent refuses an archived agent", async () => {
    const { updateAgent, input, seed, store } = setup();
    const id = await seed();
    store.agents.get(id)?.archive(T0, USER_ID);
    const versionBefore = store.agents.get(id)?.version ?? 0;
    const eventsBefore = store.configChanges.length;

    const error = await failureOf(
      updateAgent.execute(input(id, { version: versionBefore, status: AgentStatuses.PAUSED })),
    );

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(AgentsErrors.agentArchived().message);
    expect(store.agents.get(id)?.version).toBe(versionBefore);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });

  it("refuses a description over 500 characters and changes nothing", async () => {
    const { updateAgent, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    const error = await failureOf(updateAgent.execute(input(id, { description: "d".repeat(501) })));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details?.[0]?.field).toBe("description");
    expect(store.agents.get(id)?.description.value).toBe(DESCRIPTION);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });

  it("refuses an out-of-range limit and changes nothing, not even the valid fields", async () => {
    const { updateAgent, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    const error = await failureOf(
      updateAgent.execute(input(id, { status: AgentStatuses.PAUSED, maxIdenticalCalls: 1 })),
    );

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details?.[0]?.field).toBe("maxIdenticalCalls");
    expect(store.agents.get(id)?.status).toBe(AgentStatuses.ACTIVE);
    expect(store.agents.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });

  it("rolls the update back when recording the event fails", async () => {
    const { updateAgent, input, seed, store, transaction } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(updateAgent.execute(input(id, { status: AgentStatuses.PAUSED }))).rejects.toThrow(
      "outbox down",
    );

    expect(store.agents.get(id)?.status).toBe(AgentStatuses.ACTIVE);
    expect(store.agents.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });
});

describe("UpdateAgent: success", () => {
  it("runs one scoped transaction and locks the row", async () => {
    const { updateAgent, input, seed, transaction } = setup();
    const id = await seed();
    transaction.workspacesSeen.length = 0;

    await updateAgent.execute(input(id, { status: AgentStatuses.PAUSED }));

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(EDITOR_ID.value);
    expect(transaction.repositories.agents.lockedIds).toContain(id);
  });

  it("pauses the agent, bumps the version and stamps the editor and the clock's time", async () => {
    const { updateAgent, input, seed, store, clock } = setup();
    const id = await seed();
    clock.advanceSeconds(3600);

    const result = await updateAgent.execute(input(id, { status: AgentStatuses.PAUSED }));

    expect(result.status).toBe(AgentStatuses.PAUSED);
    expect(result.version).toBe(2);
    expect(result.updatedAt).toStrictEqual(T1);
    expect(store.agents.get(id)?.status).toBe(AgentStatuses.PAUSED);
    expect(store.agents.get(id)?.version).toBe(2);
    expect(store.agents.get(id)?.updatedBy?.value).toBe(EDITOR_ID.value);
  });

  it("resumes a paused agent", async () => {
    const { updateAgent, input, seed } = setup();
    const id = await seed();
    await updateAgent.execute(input(id, { status: AgentStatuses.PAUSED }));

    const result = await updateAgent.execute(
      input(id, { version: 2, status: AgentStatuses.ACTIVE }),
    );

    expect(result.status).toBe(AgentStatuses.ACTIVE);
    expect(result.version).toBe(3);
  });

  it("changes description, environment and limits together", async () => {
    const { updateAgent, input, seed } = setup();
    const id = await seed();

    const result = await updateAgent.execute(
      input(id, {
        description: "New text",
        environment: AgentEnvironments.DEVELOPMENT,
        sessionBudgetMicros: 250_000,
        maxCallsPerMinute: 60,
      }),
    );

    expect(result.description).toBe("New text");
    expect(result.environment).toBe(AgentEnvironments.DEVELOPMENT);
    expect(result.sessionBudgetMicros).toBe(250_000);
    expect(result.maxCallsPerMinute).toBe(60);
    expect(result.maxIdenticalCalls).toBe(3);
  });

  it("clears a budget with an explicit null", async () => {
    const { updateAgent, input, seed, store } = setup();
    const id = await seed({ dailyBudgetMicros: 5_000_000 });

    const result = await updateAgent.execute(input(id, { dailyBudgetMicros: null }));

    expect(result.dailyBudgetMicros).toBeNull();
    expect(store.agents.get(id)?.limits.dailyBudgetMicros).toBeNull();
    expect(store.configChanges.at(-1)?.changedFields).toStrictEqual(["dailyBudgetMicros"]);
  });

  it("leaves a limit alone when it is not given", async () => {
    const { updateAgent, input, seed } = setup();
    const id = await seed({ dailyBudgetMicros: 5_000_000 });

    const result = await updateAgent.execute(input(id, { status: AgentStatuses.PAUSED }));

    expect(result.dailyBudgetMicros).toBe(5_000_000);
  });

  it("UpdateAgent records agent.updated with field names only", async () => {
    const { updateAgent, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    await updateAgent.execute(
      input(id, {
        description: "A brand new description",
        status: AgentStatuses.PAUSED,
        maxCallsPerMinute: 60,
      }),
    );

    expect(store.configChanges).toHaveLength(eventsBefore + 1);
    const change = store.configChanges[eventsBefore];
    expect(change?.eventType).toBe(ConfigChangeEventTypes.AGENT_UPDATED);
    expect(change?.entityType).toBe(ConfigChangeEntityTypes.AGENT);
    expect(change?.entityId).toBe(id);
    expect(change?.entityNameAtEvent).toBe("support-bot");
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.actorUserId?.value).toBe(EDITOR_ID.value);
    expect(change?.actorIp).toBe(IP);
    expect(change?.occurredAt).toStrictEqual(T0);
    expect([...(change?.changedFields ?? [])].sort()).toStrictEqual([
      "description",
      "maxCallsPerMinute",
      "status",
    ]);
    const text = jsonText(change);
    expect(text).not.toContain("A brand new description");
    expect(text).not.toContain(DESCRIPTION);
  });

  it("writes no event and keeps the version when nothing actually changes", async () => {
    const { updateAgent, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const result = await updateAgent.execute(
      input(id, {
        description: DESCRIPTION,
        environment: AgentEnvironments.PRODUCTION,
        status: AgentStatuses.ACTIVE,
        maxIdenticalCalls: 3,
      }),
    );

    expect(result.version).toBe(1);
    expect(store.agents.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("writes no event for an empty patch", async () => {
    const { updateAgent, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const result = await updateAgent.execute(input(id));

    expect(result.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });
});

describe("UpdateAgent: publication request", () => {
  it("requests one agent_changed publication and puts its version in the event", async () => {
    const { updateAgent, input, seed, store } = setup();
    const id = await seed();
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await updateAgent.execute(input(id, { status: AgentStatuses.PAUSED }));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.AGENT_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("rolls the update back and records no event when the publication request fails", async () => {
    const { updateAgent, input, seed, store, transaction } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(updateAgent.execute(input(id, { status: AgentStatuses.PAUSED }))).rejects.toThrow(
      "publication down",
    );

    expect(store.agents.get(id)?.status).toBe(AgentStatuses.ACTIVE);
    expect(store.agents.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
