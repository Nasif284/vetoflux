import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryAgentsStore } from "../../../../../test/fakes/agents/repositories/in-memory-agents-store.ts";
import { InMemoryAgentsTransaction } from "../../../../../test/fakes/agents/services/in-memory-agents-transaction.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AgentEnvironments } from "../../domain/enums/agent-environment.enum.ts";
import { AgentListFilters } from "../../domain/enums/agent-list-filter.enum.ts";
import { AgentStatuses } from "../../domain/enums/agent-status.enum.ts";
import { CreateAgentUseCase } from "./create-agent.use-case.ts";
import { ListAgentsUseCase } from "./list-agents.use-case.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const listAgents = new ListAgentsUseCase({ transaction });

  async function seed(name: string, workspaceId: WorkspaceId = WORKSPACE_ID): Promise<string> {
    clock.advanceSeconds(1);
    const result = await createAgent.execute({
      workspaceId,
      userId: USER_ID,
      ip: null,
      name,
      environment: AgentEnvironments.PRODUCTION,
    });
    return result.id;
  }

  function pause(id: string): void {
    store.agents.get(id)?.changeSettings({ status: AgentStatuses.PAUSED }, 1, USER_ID, T0);
  }

  function archive(id: string): void {
    store.agents.get(id)?.archive(T0, USER_ID);
  }

  return { store, transaction, listAgents, seed, pause, archive };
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

describe("ListAgents: invalid paging is refused before any I/O", () => {
  it("ListAgents checks page and limit before any I/O", async () => {
    const { listAgents, transaction } = setup();

    const badPage = await failureOf(
      listAgents.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, page: 0 }),
    );
    const badLimit = await failureOf(
      listAgents.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, limit: 101 }),
    );

    expect(badPage.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(badPage.details).toStrictEqual([{ field: "page", rule: ErrorRules.RANGE }]);
    expect(badLimit.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(badLimit.details).toStrictEqual([{ field: "limit", rule: ErrorRules.RANGE }]);
    expect(transaction.workspacesSeen).toStrictEqual([]);
    expect(transaction.repositories.agents.calls).toBe(0);
  });

  it("refuses a non-integer page", async () => {
    const { listAgents, transaction } = setup();

    const error = await failureOf(
      listAgents.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, page: 1.5 }),
    );

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(transaction.workspacesSeen).toStrictEqual([]);
  });
});

describe("ListAgents: what is listed", () => {
  it("runs one transaction scoped to the workspace and the acting user", async () => {
    const { listAgents, transaction, seed } = setup();
    await seed("first");
    transaction.workspacesSeen.length = 0;

    await listAgents.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
  });

  it("ListAgents excludes archived agents unless status=archived", async () => {
    const { listAgents, seed, archive } = setup();
    const keptId = await seed("kept");
    const goneId = await seed("gone");
    archive(goneId);

    const defaultList = await listAgents.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });
    const archivedList = await listAgents.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      status: AgentListFilters.ARCHIVED,
    });

    expect(defaultList.items.map((item) => item.id)).toStrictEqual([keptId]);
    expect(defaultList.totalItems).toBe(1);
    expect(archivedList.items.map((item) => item.id)).toStrictEqual([goneId]);
    expect(archivedList.items[0]?.archivedAt).not.toBeNull();
  });

  it("lists active and paused agents by default", async () => {
    const { listAgents, seed, pause } = setup();
    const activeId = await seed("active-one");
    const pausedId = await seed("paused-one");
    pause(pausedId);

    const result = await listAgents.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });

    expect(result.items.map((item) => item.id)).toStrictEqual([activeId, pausedId]);
  });

  it("filters by status=paused", async () => {
    const { listAgents, seed, pause } = setup();
    await seed("active-one");
    const pausedId = await seed("paused-one");
    pause(pausedId);

    const result = await listAgents.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      status: AgentListFilters.PAUSED,
    });

    expect(result.items.map((item) => item.id)).toStrictEqual([pausedId]);
    expect(result.items[0]?.status).toBe(AgentStatuses.PAUSED);
  });

  it("filters by status=active and leaves out paused agents", async () => {
    const { listAgents, seed, pause } = setup();
    const activeId = await seed("active-one");
    pause(await seed("paused-one"));

    const result = await listAgents.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      status: AgentListFilters.ACTIVE,
    });

    expect(result.items.map((item) => item.id)).toStrictEqual([activeId]);
  });

  it("lists only the caller's workspace", async () => {
    const { listAgents, seed } = setup();
    const mineId = await seed("mine");
    await seed("theirs", OTHER_WORKSPACE_ID);

    const mine = await listAgents.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });
    const empty = await listAgents.execute({
      workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f03"),
      userId: USER_ID,
    });

    expect(mine.items.map((item) => item.id)).toStrictEqual([mineId]);
    expect(empty.items).toStrictEqual([]);
    expect(empty.totalItems).toBe(0);
  });

  it("answers the page info", async () => {
    const { listAgents, seed } = setup();
    await seed("one");
    await seed("two");
    const threeId = await seed("three");

    const result = await listAgents.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      page: 2,
      limit: 2,
    });

    expect(result.items.map((item) => item.id)).toStrictEqual([threeId]);
    expect(result.page).toBe(2);
    expect(result.limit).toBe(2);
    expect(result.totalItems).toBe(3);
    expect(result.totalPages).toBe(2);
  });

  it("defaults to page 1 with 50 per page and an empty list has no pages", async () => {
    const { listAgents } = setup();

    const result = await listAgents.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });

    expect(result.page).toBe(1);
    expect(result.limit).toBe(50);
    expect(result.totalItems).toBe(0);
    expect(result.totalPages).toBe(0);
  });

  it("returns agent summaries with their limits and no grants", async () => {
    const { listAgents, seed } = setup();
    const id = await seed("first");

    const result = await listAgents.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });

    expect(result.items[0]).toMatchObject({
      id,
      name: "first",
      description: "",
      environment: AgentEnvironments.PRODUCTION,
      status: AgentStatuses.ACTIVE,
      maxIdenticalCalls: 3,
      loopWindowSeconds: 120,
      maxCallsPerMinute: 600,
      version: 1,
    });
    expect(result.items[0]).not.toHaveProperty("grants");
  });
});
