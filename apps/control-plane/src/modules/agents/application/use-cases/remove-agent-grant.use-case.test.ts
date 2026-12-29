import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryAgentsStore } from "../../../../../test/fakes/agents/repositories/in-memory-agents-store.ts";
import { InMemoryAgentsTransaction } from "../../../../../test/fakes/agents/services/in-memory-agents-transaction.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AgentGrant } from "../../domain/entities/agent-grant.entity.ts";
import { AgentEnvironments } from "../../domain/enums/agent-environment.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { GrantableUpstreamKinds } from "../../domain/enums/grantable-upstream-kind.enum.ts";
import { ToolScopes } from "../../domain/enums/tool-scope.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import { AgentId } from "../../domain/value-objects/agent-id.value-object.ts";
import { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import type { IRemoveAgentGrantInput } from "../ports/use-cases/remove-agent-grant.use-case.port.ts";
import { CreateAgentUseCase } from "./create-agent.use-case.ts";
import { RemoveAgentGrantUseCase } from "./remove-agent-grant.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const T1 = new Date("2026-12-20T11:00:00Z");
const IP = "198.51.100.9";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const EDITOR_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f78");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const UPSTREAM_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f55";

function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const removeGrant = new RemoveAgentGrantUseCase({ transaction, clock });

  async function seed(name = "support-bot"): Promise<string> {
    const result = await createAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      name,
      description: "Answers tickets",
      environment: AgentEnvironments.PRODUCTION,
    });
    return result.id;
  }

  function addGrant(agentId: string, upstreamId = UPSTREAM_ID): string {
    const grantId = `grant-${agentId}-${upstreamId}`;
    const grant = AgentGrant.set({
      id: grantId,
      workspaceId: WORKSPACE_ID,
      agentId: AgentId.create(agentId),
      upstreamId: UpstreamId.create(upstreamId),
      upstreamKind: GrantableUpstreamKinds.MCP_REMOTE,
      toolScope: ToolScopes.ALL,
      allowedToolNames: [],
      allowedModels: [],
      maxOutputTokens: null,
      actor: USER_ID,
      now: T0,
    });
    store.grants.push({ grant, upstreamName: "github-mcp" });
    return grantId;
  }

  function input(agentId: string, overrides: Partial<IRemoveAgentGrantInput> = {}) {
    return {
      workspaceId: WORKSPACE_ID,
      userId: EDITOR_ID,
      ip: IP,
      agentId,
      upstreamId: UPSTREAM_ID,
      ...overrides,
    };
  }

  return { store, transaction, clock, removeGrant, seed, addGrant, input };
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

describe("RemoveAgentGrant: not found", () => {
  it("answers agentNotFound for a malformed agent id without opening a transaction", async () => {
    const { removeGrant, input, transaction } = setup();

    const error = await failureOf(removeGrant.execute(input("nope")));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
    expect(transaction.workspacesSeen).toHaveLength(0);
  });

  it("answers grantNotFound for a malformed upstream id without opening a transaction", async () => {
    const { removeGrant, input, transaction } = setup();

    const error = await failureOf(removeGrant.execute(input(UNKNOWN_ID, { upstreamId: "nope" })));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.grantNotFound().message);
    expect(transaction.workspacesSeen).toHaveLength(0);
  });

  it("answers agentNotFound for an unknown agent and for another workspace's agent", async () => {
    const { removeGrant, input, seed, addGrant, store } = setup();
    const id = await seed();
    addGrant(id);

    const unknown = await failureOf(removeGrant.execute(input(UNKNOWN_ID)));
    const foreign = await failureOf(
      removeGrant.execute({ ...input(id), workspaceId: OTHER_WORKSPACE_ID }),
    );

    expect(unknown.message).toBe(AgentsErrors.agentNotFound().message);
    expect(foreign.code).toBe(ErrorCodes.NOT_FOUND);
    expect(foreign.message).toBe(AgentsErrors.agentNotFound().message);
    expect(store.grants).toHaveLength(1);
  });

  it("RemoveAgentGrant fails with VF_NOT_FOUND when no grant exists", async () => {
    const { removeGrant, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const error = await failureOf(removeGrant.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.grantNotFound().message);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });
});

describe("RemoveAgentGrant: refusals change nothing", () => {
  it("fails for an archived agent and keeps the grant", async () => {
    const { removeGrant, input, seed, addGrant, store } = setup();
    const id = await seed();
    addGrant(id);
    store.agents.get(id)?.archive(T0, USER_ID);
    const eventsBefore = store.configChanges.length;

    const error = await failureOf(removeGrant.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(AgentsErrors.agentArchived().message);
    expect(store.grants).toHaveLength(1);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });

  it("rolls the delete back when the outbox write fails", async () => {
    const { removeGrant, input, seed, addGrant, store, transaction } = setup();
    const id = await seed();
    addGrant(id);
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(removeGrant.execute(input(id))).rejects.toThrow("outbox down");

    expect(store.grants).toHaveLength(1);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });
});

describe("RemoveAgentGrant: success", () => {
  it("deletes the grant and records agent.grant_removed with the removed grant's id", async () => {
    const { removeGrant, input, seed, addGrant, store, clock, transaction } = setup();
    const id = await seed();
    const grantId = addGrant(id);
    const eventsBefore = store.configChanges.length;
    transaction.workspacesSeen.length = 0;
    clock.advanceSeconds(3600);

    await expect(removeGrant.execute(input(id))).resolves.toBeUndefined();

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(store.grants).toHaveLength(0);
    const events = store.configChanges.slice(eventsBefore);
    expect(events).toHaveLength(1);
    expect(events[0]?.eventType).toBe(ConfigChangeEventTypes.GRANT_REMOVED);
    expect(events[0]?.entityType).toBe(ConfigChangeEntityTypes.AGENT_GRANT);
    expect(events[0]?.entityId).toBe(grantId);
    expect(events[0]?.entityNameAtEvent).toBe("support-bot");
    expect(events[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(events[0]?.actorUserId?.value).toBe(EDITOR_ID.value);
    expect(events[0]?.actorIp).toBe(IP);
    expect(events[0]?.changedFields).toStrictEqual([]);
    expect(events[0]?.occurredAt).toStrictEqual(T1);
  });

  it("leaves another agent's grant to the same upstream untouched", async () => {
    const { removeGrant, input, seed, addGrant, store } = setup();
    const id = await seed();
    const otherId = await seed("billing-bot");
    addGrant(id);
    const otherGrantId = addGrant(otherId);

    await removeGrant.execute(input(id));

    expect(store.grants).toHaveLength(1);
    expect(store.grants[0]?.grant.id).toBe(otherGrantId);
  });
});

describe("RemoveAgentGrant: publication request", () => {
  it("requests one agent_changed publication and puts its version in the event", async () => {
    const { removeGrant, input, seed, addGrant, store } = setup();
    const id = await seed();
    addGrant(id);
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await removeGrant.execute(input(id));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.AGENT_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("keeps the grant and records no event when the publication request fails", async () => {
    const { removeGrant, input, seed, addGrant, store, transaction } = setup();
    const id = await seed();
    addGrant(id);
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(removeGrant.execute(input(id))).rejects.toThrow("publication down");

    expect(store.grants).toHaveLength(1);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
