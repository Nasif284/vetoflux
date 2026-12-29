import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { AgentGrant } from "../../../../src/modules/agents/domain/entities/agent-grant.entity.ts";
import { GrantableUpstreamKinds } from "../../../../src/modules/agents/domain/enums/grantable-upstream-kind.enum.ts";
import {
  ToolScopes,
  type ToolScope,
} from "../../../../src/modules/agents/domain/enums/tool-scope.enum.ts";
import { AgentId } from "../../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import { UpstreamId } from "../../../../src/modules/agents/domain/value-objects/upstream-id.value-object.ts";
import { PrismaAgentGrantRepository } from "../../../../src/modules/agents/infrastructure/repositories/prisma-agent-grant.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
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
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "../../upstreams/upstreams-seed.ts";
import { seedAdminAgent, seedAdminGrant } from "../agents-seed.ts";

const AGENT_1 = rowId(201);
const AGENT_2 = rowId(202);
const AGENT_B = rowId(290);
const UPSTREAM_1 = rowId(101);
const UPSTREAM_2 = rowId(102);
const UPSTREAM_B = rowId(190);
const GRANT_1 = rowId(401);
const GRANT_2 = rowId(402);
const GRANT_NEW = rowId(499);
const T0 = new Date("2026-12-21T09:00:00Z");
const T1 = new Date("2026-12-22T09:00:00Z");

interface IStoredGrant {
  id: string;
  toolScope: string;
  allowedToolNames: string[];
  maxOutputTokens: number | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

describe("PrismaAgentGrantRepository", () => {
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
    await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
    await seedAdminAgent(admin, AGENT_2, WORKSPACE_A, "billing-bot");
    await seedAdminAgent(admin, AGENT_B, WORKSPACE_B, "other-bot");
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "slack-mcp");
    await seedAdminUpstream(admin, UPSTREAM_2, WORKSPACE_A, "github-mcp");
    await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");
  });

  function inWorkspaceA<T>(
    work: (repository: PrismaAgentGrantRepository) => Promise<T>,
  ): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      work(new PrismaAgentGrantRepository(tx)),
    );
  }

  function aGrant(
    options: {
      id?: string;
      agentId?: string;
      upstreamId?: string;
      workspaceId?: string;
      toolScope?: ToolScope;
      toolNames?: string[];
      actor?: string;
      now?: Date;
    } = {},
  ): AgentGrant {
    const toolScope = options.toolScope ?? ToolScopes.ALL;
    return AgentGrant.set({
      id: options.id ?? GRANT_NEW,
      workspaceId: WorkspaceId.create(options.workspaceId ?? WORKSPACE_A),
      agentId: AgentId.create(options.agentId ?? AGENT_1),
      upstreamId: UpstreamId.create(options.upstreamId ?? UPSTREAM_1),
      upstreamKind: GrantableUpstreamKinds.MCP_REMOTE,
      toolScope,
      allowedToolNames: toolScope === ToolScopes.LISTED ? (options.toolNames ?? ["search"]) : [],
      allowedModels: [],
      maxOutputTokens: null,
      actor: UserId.create(options.actor ?? USER_A),
      now: options.now ?? T0,
    });
  }

  async function storedGrants(): Promise<IStoredGrant[]> {
    return admin.$queryRaw<IStoredGrant[]>`
      SELECT id::text AS id, tool_scope AS "toolScope", allowed_tool_names AS "allowedToolNames",
             max_output_tokens AS "maxOutputTokens", created_by::text AS "createdBy",
             created_at AS "createdAt", updated_at AS "updatedAt"
      FROM agent_grants ORDER BY id`;
  }

  const agent1 = AgentId.create(AGENT_1);
  const upstream1 = UpstreamId.create(UPSTREAM_1);

  describe("findFor", () => {
    it("returns the agent's grant to the upstream with its settings", async () => {
      await inWorkspaceA((repository) =>
        repository.upsert(aGrant({ toolScope: ToolScopes.LISTED, toolNames: ["search", "read"] })),
      );

      const found = await inWorkspaceA((repository) => repository.findFor(agent1, upstream1));

      expect(found?.id).toBe(GRANT_NEW);
      expect(found?.toolScope).toBe(ToolScopes.LISTED);
      expect(found?.allowedToolNames.values).toEqual(["search", "read"]);
      expect(found?.allowedModels).toEqual([]);
      expect(found?.maxOutputTokens).toBeNull();
      expect(found?.createdBy?.value).toBe(USER_A);
      expect(found?.createdAt).toEqual(T0);
    });

    it("returns null when the agent has no grant to that upstream", async () => {
      await seedAdminGrant(admin, {
        id: GRANT_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        upstreamId: UPSTREAM_2,
      });

      const found = await inWorkspaceA((repository) => repository.findFor(agent1, upstream1));

      expect(found).toBeNull();
    });

    it("returns null for another workspace's agent and upstream", async () => {
      await seedAdminGrant(admin, {
        id: rowId(490),
        workspaceId: WORKSPACE_B,
        agentId: AGENT_B,
        upstreamId: UPSTREAM_B,
      });

      const found = await inWorkspaceA((repository) =>
        repository.findFor(AgentId.create(AGENT_B), UpstreamId.create(UPSTREAM_B)),
      );

      expect(found).toBeNull();
    });
  });

  describe("a grant whose creator's user row was deleted (created_by set to NULL)", () => {
    beforeEach(async () => {
      await seedAdminGrant(admin, {
        id: GRANT_NEW,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        upstreamId: UPSTREAM_1,
      });
      await admin.$executeRaw`UPDATE agent_grants SET created_by = NULL`;
    });

    it("still reads, lists and removes the grant", async () => {
      const found = await inWorkspaceA((repository) => repository.findFor(agent1, upstream1));
      const listed = await inWorkspaceA((repository) =>
        repository.listByAgentWithUpstreamNames(agent1),
      );
      const removed = await inWorkspaceA((repository) => repository.remove(agent1, upstream1));

      expect(found?.createdBy).toBeNull();
      expect(listed).toHaveLength(1);
      expect(removed?.createdBy).toBeNull();
      expect(await storedGrants()).toEqual([]);
    });
  });

  describe("upsert", () => {
    it("inserts a new grant and returns the stored row", async () => {
      const stored = await inWorkspaceA((repository) => repository.upsert(aGrant()));

      expect(stored.id).toBe(GRANT_NEW);
      expect(await storedGrants()).toEqual([
        {
          id: GRANT_NEW,
          toolScope: "all",
          allowedToolNames: [],
          maxOutputTokens: null,
          createdBy: USER_A,
          createdAt: T0,
          updatedAt: T0,
        },
      ]);
    });

    it("on conflict keeps the stored id and created_at and replaces the settings", async () => {
      await seedAdminGrant(admin, {
        id: GRANT_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        upstreamId: UPSTREAM_1,
        createdAt: T0.toISOString(),
      });
      const replacement = aGrant({
        id: GRANT_NEW,
        toolScope: ToolScopes.LISTED,
        toolNames: ["search"],
        actor: USER_B,
        now: T1,
      });

      const stored = await inWorkspaceA((repository) => repository.upsert(replacement));

      expect(stored.id).toBe(GRANT_1);
      expect(stored.createdAt).toEqual(T0);
      expect(stored.createdBy?.value).toBe(USER_A);
      expect(stored.toolScope).toBe(ToolScopes.LISTED);
      expect(stored.allowedToolNames.values).toEqual(["search"]);
      expect(stored.updatedAt).toEqual(T1);
      expect(await storedGrants()).toEqual([
        {
          id: GRANT_1,
          toolScope: "listed",
          allowedToolNames: ["search"],
          maxOutputTokens: null,
          createdBy: USER_A,
          createdAt: T0,
          updatedAt: T1,
        },
      ]);
    });

    it("keeps one row per agent and upstream pair when upserted twice", async () => {
      await inWorkspaceA((repository) => repository.upsert(aGrant({ id: GRANT_1 })));
      await inWorkspaceA((repository) => repository.upsert(aGrant({ id: GRANT_2 })));

      const rows = await storedGrants();

      expect(rows.map((row) => row.id)).toEqual([GRANT_1]);
    });

    it("refuses a grant for workspace B's upstream under workspace A's context", async () => {
      const error = await rejectionOf(
        inWorkspaceA((repository) =>
          repository.upsert(aGrant({ upstreamId: UPSTREAM_B, workspaceId: WORKSPACE_B })),
        ),
      );

      expect(String(error)).toMatch(/row-level security/i);
      expect(await storedGrants()).toEqual([]);
    });

    it("refuses a grant to workspace B's upstream stamped with workspace A", async () => {
      const error = await rejectionOf(
        inWorkspaceA((repository) => repository.upsert(aGrant({ upstreamId: UPSTREAM_B }))),
      );

      expect(String(error)).toMatch(/foreign key|fk_agent_grants/i);
      expect(await storedGrants()).toEqual([]);
    });
  });

  describe("remove", () => {
    it("deletes the grant and returns it", async () => {
      await inWorkspaceA((repository) =>
        repository.upsert(aGrant({ toolScope: ToolScopes.LISTED, toolNames: ["search"] })),
      );

      const removed = await inWorkspaceA((repository) => repository.remove(agent1, upstream1));

      expect(removed?.id).toBe(GRANT_NEW);
      expect(removed?.toolScope).toBe(ToolScopes.LISTED);
      expect(removed?.allowedToolNames.values).toEqual(["search"]);
      expect(await storedGrants()).toEqual([]);
    });

    it("returns null when there was no grant, and deletes nothing else", async () => {
      await seedAdminGrant(admin, {
        id: GRANT_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        upstreamId: UPSTREAM_2,
      });

      const removed = await inWorkspaceA((repository) => repository.remove(agent1, upstream1));

      expect(removed).toBeNull();
      expect((await storedGrants()).map((row) => row.id)).toEqual([GRANT_1]);
    });

    it("does not delete another workspace's grant", async () => {
      await seedAdminGrant(admin, {
        id: rowId(490),
        workspaceId: WORKSPACE_B,
        agentId: AGENT_B,
        upstreamId: UPSTREAM_B,
      });

      const removed = await inWorkspaceA((repository) =>
        repository.remove(AgentId.create(AGENT_B), UpstreamId.create(UPSTREAM_B)),
      );

      expect(removed).toBeNull();
      expect((await storedGrants()).map((row) => row.id)).toEqual([rowId(490)]);
    });
  });

  describe("listByAgentWithUpstreamNames", () => {
    it("returns the agent's grants with the upstream names, ordered by name", async () => {
      await seedAdminGrant(admin, {
        id: GRANT_1,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        upstreamId: UPSTREAM_1,
      });
      await seedAdminGrant(admin, {
        id: GRANT_2,
        workspaceId: WORKSPACE_A,
        agentId: AGENT_1,
        upstreamId: UPSTREAM_2,
      });
      await seedAdminGrant(admin, {
        id: rowId(403),
        workspaceId: WORKSPACE_A,
        agentId: AGENT_2,
        upstreamId: UPSTREAM_1,
      });

      const listed = await inWorkspaceA((repository) =>
        repository.listByAgentWithUpstreamNames(agent1),
      );

      expect(listed.map((entry) => entry.upstreamName)).toEqual(["github-mcp", "slack-mcp"]);
      expect(listed.map((entry) => entry.grant.id)).toEqual([GRANT_2, GRANT_1]);
      expect(listed.map((entry) => entry.grant.upstreamId.value)).toEqual([UPSTREAM_2, UPSTREAM_1]);
    });

    it("returns an empty list for an agent without grants", async () => {
      const listed = await inWorkspaceA((repository) =>
        repository.listByAgentWithUpstreamNames(agent1),
      );

      expect(listed).toEqual([]);
    });

    it("returns nothing for another workspace's agent", async () => {
      await seedAdminGrant(admin, {
        id: rowId(490),
        workspaceId: WORKSPACE_B,
        agentId: AGENT_B,
        upstreamId: UPSTREAM_B,
      });

      const listed = await inWorkspaceA((repository) =>
        repository.listByAgentWithUpstreamNames(AgentId.create(AGENT_B)),
      );

      expect(listed).toEqual([]);
    });

    it("fails without a workspace context instead of returning an empty list", async () => {
      const error = await rejectionOf(
        app.$transaction((tx) =>
          new PrismaAgentGrantRepository(tx).listByAgentWithUpstreamNames(agent1),
        ),
      );

      expect(String(error)).toMatch(/no workspace context|insufficient_privilege|42501/i);
    });
  });

  it("counts the grants and listed names of live agents in this workspace only", async () => {
    const archived = rowId(203);
    await seedAdminAgent(admin, archived, WORKSPACE_A, "old-bot", { archived: true });
    const grants = [
      { id: GRANT_1, workspaceId: WORKSPACE_A, agentId: AGENT_1, upstreamId: UPSTREAM_1 },
      { id: GRANT_2, workspaceId: WORKSPACE_A, agentId: AGENT_2, upstreamId: UPSTREAM_1 },
      { id: rowId(403), workspaceId: WORKSPACE_A, agentId: archived, upstreamId: UPSTREAM_1 },
      { id: rowId(404), workspaceId: WORKSPACE_B, agentId: AGENT_B, upstreamId: UPSTREAM_B },
    ];
    for (const grant of grants) {
      await seedAdminGrant(admin, grant);
    }
    await admin.$executeRaw`
      UPDATE agent_grants SET tool_scope = 'listed', allowed_tool_names = ARRAY['search', 'read']
      WHERE id <> ${GRANT_2}::uuid`;

    const usage = await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      new PrismaAgentGrantRepository(tx).usageIn(WorkspaceId.create(WORKSPACE_A)),
    );

    expect(usage).toEqual({ grants: 2, toolNames: 2 });
  });
});
