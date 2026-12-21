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
import { GrantableUpstreamKinds } from "../../domain/enums/grantable-upstream-kind.enum.ts";
import { ToolScopes, type ToolScope } from "../../domain/enums/tool-scope.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import { AgentId } from "../../domain/value-objects/agent-id.value-object.ts";
import { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import { CreateAgentUseCase } from "./create-agent.use-case.ts";
import { GetAgentUseCase } from "./get-agent.use-case.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const UPSTREAM_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f55";
const OTHER_UPSTREAM_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f56";

function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const getAgent = new GetAgentUseCase({ transaction });

  async function seed(name = "support-bot"): Promise<string> {
    const result = await createAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: null,
      name,
      description: "Answers tickets",
      environment: AgentEnvironments.STAGING,
    });
    return result.id;
  }

  function addGrant(
    agentId: string,
    upstreamId: string,
    upstreamName: string,
    scope: { toolScope: ToolScope; tools: string[] } = { toolScope: ToolScopes.ALL, tools: [] },
  ): void {
    const grant = AgentGrant.set({
      id: `grant-${upstreamId}`,
      workspaceId: WORKSPACE_ID,
      agentId: AgentId.create(agentId),
      upstreamId: UpstreamId.create(upstreamId),
      upstreamKind: GrantableUpstreamKinds.MCP_REMOTE,
      toolScope: scope.toolScope,
      allowedToolNames: scope.tools,
      allowedModels: [],
      maxOutputTokens: null,
      actor: USER_ID,
      now: T0,
    });
    store.grants.push({ grant, upstreamName });
  }

  return { store, transaction, getAgent, seed, addGrant };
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

describe("GetAgent: not found", () => {
  it("answers agentNotFound for a malformed id", async () => {
    const { getAgent } = setup();

    const error = await failureOf(
      getAgent.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, agentId: "nope" }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
  });

  it("answers agentNotFound for an unknown id", async () => {
    const { getAgent } = setup();

    const error = await failureOf(
      getAgent.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, agentId: UNKNOWN_ID }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
  });

  it("answers the same agentNotFound for another workspace's agent", async () => {
    const { getAgent, seed } = setup();
    const id = await seed();

    const error = await failureOf(
      getAgent.execute({ workspaceId: OTHER_WORKSPACE_ID, userId: USER_ID, agentId: id }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
  });
});

describe("GetAgent: success", () => {
  it("runs one transaction scoped to the workspace and the acting user", async () => {
    const { getAgent, seed, transaction } = setup();
    const id = await seed();
    transaction.workspacesSeen.length = 0;

    await getAgent.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, agentId: id });

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
  });

  it("returns the agent with an empty grant list when it has none", async () => {
    const { getAgent, seed } = setup();
    const id = await seed();

    const result = await getAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      agentId: id,
    });

    expect(result).toMatchObject({
      id,
      name: "support-bot",
      description: "Answers tickets",
      environment: AgentEnvironments.STAGING,
      version: 1,
      archivedAt: null,
    });
    expect(result.grants).toStrictEqual([]);
  });

  it("returns the grants with their upstream names", async () => {
    const { getAgent, seed, addGrant } = setup();
    const id = await seed();
    addGrant(id, UPSTREAM_ID, "github-mcp");
    addGrant(id, OTHER_UPSTREAM_ID, "search-mcp", {
      toolScope: ToolScopes.LISTED,
      tools: ["search_docs"],
    });

    const result = await getAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      agentId: id,
    });

    expect(result.grants).toHaveLength(2);
    expect(result.grants[0]).toMatchObject({
      upstreamId: UPSTREAM_ID,
      upstreamName: "github-mcp",
      toolScope: ToolScopes.ALL,
      allowedToolNames: [],
      allowedModels: [],
      maxOutputTokens: null,
      createdAt: T0,
      updatedAt: T0,
    });
    expect(result.grants[1]).toMatchObject({
      upstreamId: OTHER_UPSTREAM_ID,
      upstreamName: "search-mcp",
      toolScope: ToolScopes.LISTED,
      allowedToolNames: ["search_docs"],
    });
  });

  it("returns only the grants of the requested agent", async () => {
    const { getAgent, seed, addGrant } = setup();
    const id = await seed("first-bot");
    const otherId = await seed("second-bot");
    addGrant(otherId, UPSTREAM_ID, "github-mcp");

    const result = await getAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      agentId: id,
    });

    expect(result.grants).toStrictEqual([]);
  });

  it("returns an archived agent with its archivedAt set", async () => {
    const { getAgent, seed, store } = setup();
    const id = await seed();
    store.agents.get(id)?.archive(T0, USER_ID);

    const result = await getAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      agentId: id,
    });

    expect(result.id).toBe(id);
    expect(result.archivedAt).toStrictEqual(T0);
  });

  it("does not lock the row or write anything", async () => {
    const { getAgent, seed, transaction, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    await getAgent.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, agentId: id });

    expect(transaction.repositories.agents.lockedIds).toStrictEqual([]);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
