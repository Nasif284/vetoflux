import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { AgentEnvironments } from "../../../../src/modules/agents/domain/enums/agent-environment.enum.ts";
import { AgentListFilters } from "../../../../src/modules/agents/domain/enums/agent-list-filter.enum.ts";
import { AgentStatuses } from "../../../../src/modules/agents/domain/enums/agent-status.enum.ts";
import { AgentDescription } from "../../../../src/modules/agents/domain/value-objects/agent-description.value-object.ts";
import { AgentId } from "../../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import { PrismaAgentRepository } from "../../../../src/modules/agents/infrastructure/repositories/prisma-agent.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import {
  USER_A,
  USER_B,
  WORKSPACE_A,
  WORKSPACE_B,
  rejectionOf,
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
} from "../../upstreams/upstreams-seed.ts";
import { buildAgent, seedAdminAgent } from "../agents-seed.ts";

const AGENT_1 = rowId(201);
const AGENT_2 = rowId(202);
const AGENT_3 = rowId(203);
const AGENT_B = rowId(290);
const FIRST_PAGE = Pagination.create(1, 50);
const ANY_STATUS = { status: null };

interface IStoredAgent {
  name: string;
  description: string | null;
  environment: string;
  status: string;
  maxCallsPerMinute: number;
  updatedBy: string;
  archivedAt: Date | null;
  version: number;
}

describe("PrismaAgentRepository", () => {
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
  });

  function inWorkspaceA<T>(work: (repository: PrismaAgentRepository) => Promise<T>): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      work(new PrismaAgentRepository(tx)),
    );
  }

  async function storedAgent(id: string): Promise<IStoredAgent> {
    const rows = await admin.$queryRaw<IStoredAgent[]>`
      SELECT name, description, environment, status, max_calls_per_minute AS "maxCallsPerMinute",
             updated_by::text AS "updatedBy", archived_at AS "archivedAt", version
      FROM agents WHERE id = ${id}::uuid`;
    const [row] = rows;
    if (row === undefined) {
      throw new Error("expected a stored agent");
    }
    return row;
  }

  const scopeA = WorkspaceId.create(WORKSPACE_A);

  async function loadAgent1(): Promise<
    NonNullable<Awaited<ReturnType<PrismaAgentRepository["findById"]>>>
  > {
    const agent = await inWorkspaceA((repository) =>
      repository.findById(scopeA, AgentId.create(AGENT_1)),
    );
    if (agent === null) {
      throw new Error("expected the seeded agent");
    }
    return agent;
  }

  describe("insert and findById", () => {
    it("stores an agent and reads it back with the same values", async () => {
      const agent = buildAgent({
        id: AGENT_1,
        name: "support-bot",
        description: "Answers tickets",
      });

      await inWorkspaceA((repository) => repository.insert(agent));
      const found = await loadAgent1();

      expect(found.id.value).toBe(AGENT_1);
      expect(found.name.value).toBe("support-bot");
      expect(found.description.value).toBe("Answers tickets");
      expect(found.environment).toBe(AgentEnvironments.PRODUCTION);
      expect(found.status).toBe(AgentStatuses.ACTIVE);
      expect(found.limits.maxCallsPerMinute).toBe(600);
      expect(found.limits.dailyBudgetMicros).toBeNull();
      expect(found.createdBy?.value).toBe(USER_A);
      expect(found.createdAt).toEqual(agent.createdAt);
      expect(found.archivedAt).toBeNull();
      expect(found.version).toBe(1);
    });

    it("reads an empty description back as empty", async () => {
      await inWorkspaceA((repository) => repository.insert(buildAgent({ id: AGENT_1 })));

      const found = await loadAgent1();

      expect(found.description.value).toBe("");
    });

    it("answers agentNameTaken when a live agent in the workspace has the name", async () => {
      await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");

      const error = await rejectionOf(
        inWorkspaceA((repository) =>
          repository.insert(buildAgent({ id: AGENT_2, name: "support-bot" })),
        ),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe(ErrorCodes.CONFLICT);
      expect((error as DomainError).message).toBe("An agent with this name already exists.");
    });

    it("allows the name again once the agent holding it is archived", async () => {
      await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot", { archived: true });

      await inWorkspaceA((repository) =>
        repository.insert(buildAgent({ id: AGENT_2, name: "support-bot" })),
      );

      expect((await storedAgent(AGENT_2)).name).toBe("support-bot");
    });

    it("allows the same name in another workspace", async () => {
      await seedAdminAgent(admin, AGENT_B, WORKSPACE_B, "support-bot");

      await inWorkspaceA((repository) =>
        repository.insert(buildAgent({ id: AGENT_1, name: "support-bot" })),
      );

      expect((await storedAgent(AGENT_1)).name).toBe("support-bot");
    });

    it("refuses an agent for workspace B under workspace A's context", async () => {
      const error = await rejectionOf(
        inWorkspaceA((repository) =>
          repository.insert(buildAgent({ id: AGENT_1, workspaceId: WORKSPACE_B })),
        ),
      );

      expect(String(error)).toMatch(/row-level security/i);
    });

    it("returns null for another workspace's agent", async () => {
      await seedAdminAgent(admin, AGENT_B, WORKSPACE_B, "other-bot");

      const found = await inWorkspaceA((repository) =>
        repository.findById(WorkspaceId.create(WORKSPACE_B), AgentId.create(AGENT_B)),
      );

      expect(found).toBeNull();
    });

    it("returns null for an unknown id", async () => {
      const found = await inWorkspaceA((repository) =>
        repository.findById(scopeA, AgentId.create(AGENT_3)),
      );

      expect(found).toBeNull();
    });

    it("returns an archived agent", async () => {
      await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "old-bot", { archived: true });

      const found = await loadAgent1();

      expect(found.isArchived()).toBe(true);
    });

    it("finds nothing without a workspace context", async () => {
      await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");

      const found = await app.$transaction((tx) =>
        new PrismaAgentRepository(tx).findById(scopeA, AgentId.create(AGENT_1)),
      );

      expect(found).toBeNull();
    });
  });

  describe("an agent whose author's user row was deleted (created_by, updated_by NULL)", () => {
    beforeEach(async () => {
      await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
      await admin.$executeRaw`
        UPDATE agents SET created_by = NULL, updated_by = NULL WHERE id = ${AGENT_1}::uuid`;
    });

    it("still reads and locks the agent, with no author", async () => {
      const agent = await loadAgent1();
      const locked = await inWorkspaceA((repository) =>
        repository.findForUpdate(scopeA, AgentId.create(AGENT_1)),
      );

      expect(agent.createdBy).toBeNull();
      expect(agent.updatedBy).toBeNull();
      expect(locked?.id.value).toBe(AGENT_1);
    });

    it("can still be archived, which records the new actor", async () => {
      const agent = await loadAgent1();
      agent.archive(new Date("2026-12-22T10:00:00Z"), UserId.create(USER_A));

      await inWorkspaceA((repository) => repository.update(agent));

      const stored = await storedAgent(AGENT_1);
      expect(stored.archivedAt).not.toBeNull();
      expect(stored.updatedBy).toBe(USER_A);
    });
  });

  describe("findForUpdate", () => {
    it("returns the agent and holds its row lock until the transaction ends", async () => {
      await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked: () => void = () => undefined;
      const hasLock = new Promise<void>((resolve) => {
        locked = resolve;
      });
      let lockedId: string | undefined;

      const holder = inWorkspaceA(async (repository) => {
        const found = await repository.findForUpdate(scopeA, AgentId.create(AGENT_1));
        lockedId = found?.id.value;
        locked();
        await gate;
      });
      await hasLock;
      const contender = withWorkspace(
        app,
        { workspaceId: WORKSPACE_A, userId: USER_A },
        async (tx) => {
          await tx.$executeRaw`SET LOCAL lock_timeout = '300ms'`;
          return tx.$queryRaw`SELECT id FROM agents WHERE id = ${AGENT_1}::uuid FOR UPDATE`;
        },
      );
      const error = await rejectionOf(contender);
      release();
      await holder;

      expect(lockedId).toBe(AGENT_1);
      expect(String(error)).toMatch(/lock timeout|55P03/i);
    });

    it("returns null for another workspace's agent", async () => {
      await seedAdminAgent(admin, AGENT_B, WORKSPACE_B, "other-bot");

      const found = await inWorkspaceA((repository) =>
        repository.findForUpdate(WorkspaceId.create(WORKSPACE_B), AgentId.create(AGENT_B)),
      );

      expect(found).toBeNull();
    });

    it("returns null for an unknown id", async () => {
      const found = await inWorkspaceA((repository) =>
        repository.findForUpdate(scopeA, AgentId.create(AGENT_3)),
      );

      expect(found).toBeNull();
    });
  });

  describe("list", () => {
    beforeEach(async () => {
      await seedAdminAgent(admin, AGENT_3, WORKSPACE_A, "third", {
        createdAt: "2026-12-21T09:00:00Z",
      });
      await seedAdminAgent(admin, AGENT_2, WORKSPACE_A, "second", {
        createdAt: "2026-12-21T09:00:00Z",
        status: "paused",
      });
      await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "first", {
        createdAt: "2026-12-20T09:00:00Z",
      });
      await seedAdminAgent(admin, rowId(204), WORKSPACE_A, "gone", {
        createdAt: "2026-12-19T09:00:00Z",
        archived: true,
      });
      await seedAdminAgent(admin, AGENT_B, WORKSPACE_B, "other-bot");
    });

    it("lists active and paused agents by created_at then id, archived excluded", async () => {
      const page = await inWorkspaceA((repository) =>
        repository.list(scopeA, ANY_STATUS, FIRST_PAGE),
      );

      expect(page.items.map((agent) => agent.id.value)).toEqual([AGENT_1, AGENT_2, AGENT_3]);
      expect(page.totalItems).toBe(3);
    });

    it("filters by active, paused and archived", async () => {
      const active = await inWorkspaceA((repository) =>
        repository.list(scopeA, { status: AgentListFilters.ACTIVE }, FIRST_PAGE),
      );
      const paused = await inWorkspaceA((repository) =>
        repository.list(scopeA, { status: AgentListFilters.PAUSED }, FIRST_PAGE),
      );
      const archived = await inWorkspaceA((repository) =>
        repository.list(scopeA, { status: AgentListFilters.ARCHIVED }, FIRST_PAGE),
      );

      expect(active.items.map((agent) => agent.name.value)).toEqual(["first", "third"]);
      expect(paused.items.map((agent) => agent.name.value)).toEqual(["second"]);
      expect(archived.items.map((agent) => agent.name.value)).toEqual(["gone"]);
    });

    it("returns the page slice with the total of all matches", async () => {
      const secondPage = await inWorkspaceA((repository) =>
        repository.list(scopeA, ANY_STATUS, Pagination.create(2, 2)),
      );

      expect(secondPage.items.map((agent) => agent.id.value)).toEqual([AGENT_3]);
      expect(secondPage.totalItems).toBe(3);
    });

    it("never lists another workspace's agents", async () => {
      const page = await withWorkspace(app, { workspaceId: WORKSPACE_B, userId: USER_B }, (tx) =>
        new PrismaAgentRepository(tx).list(WorkspaceId.create(WORKSPACE_B), ANY_STATUS, FIRST_PAGE),
      );

      expect(page.items.map((agent) => agent.name.value)).toEqual(["other-bot"]);
    });

    it("returns an empty page with a zero total when nothing matches", async () => {
      await admin.$executeRaw`DELETE FROM agents WHERE workspace_id = ${WORKSPACE_A}::uuid`;

      const page = await inWorkspaceA((repository) =>
        repository.list(scopeA, ANY_STATUS, FIRST_PAGE),
      );

      expect(page).toEqual({ items: [], totalItems: 0 });
    });
  });

  describe("update", () => {
    it("stores the settings, the actor, the timestamp and the new version", async () => {
      await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
      const agent = await loadAgent1();
      agent.changeSettings(
        {
          description: AgentDescription.create("Now documented"),
          environment: AgentEnvironments.STAGING,
          status: AgentStatuses.PAUSED,
          limits: { maxCallsPerMinute: 50 },
        },
        1,
        UserId.create(USER_B),
        new Date("2026-12-22T10:00:00Z"),
      );

      await inWorkspaceA((repository) => repository.update(agent));

      expect(await storedAgent(AGENT_1)).toEqual({
        name: "support-bot",
        description: "Now documented",
        environment: "staging",
        status: "paused",
        maxCallsPerMinute: 50,
        updatedBy: USER_B,
        archivedAt: null,
        version: 2,
      });
    });

    it("stores the archive timestamp", async () => {
      await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
      const agent = await loadAgent1();
      const archivedAt = new Date("2026-12-22T10:00:00Z");
      agent.archive(archivedAt, UserId.create(USER_A));

      await inWorkspaceA((repository) => repository.update(agent));

      expect((await storedAgent(AGENT_1)).archivedAt).toEqual(archivedAt);
    });

    it("does not change another workspace's agent and throws", async () => {
      await seedAdminAgent(admin, AGENT_B, WORKSPACE_B, "other-bot");
      const foreign = buildAgent({ id: AGENT_B, workspaceId: WORKSPACE_B, name: "other-bot" });
      foreign.archive(new Date("2026-12-22T10:00:00Z"), UserId.create(USER_A));

      const error = await rejectionOf(inWorkspaceA((repository) => repository.update(foreign)));

      expect(error).toBeInstanceOf(Error);
      expect((await storedAgent(AGENT_B)).archivedAt).toBeNull();
    });

    it("throws for an agent that does not exist", async () => {
      const missing = buildAgent({ id: AGENT_3, name: "missing" });

      const error = await rejectionOf(inWorkspaceA((repository) => repository.update(missing)));

      expect(error).toBeInstanceOf(Error);
    });
  });
});
