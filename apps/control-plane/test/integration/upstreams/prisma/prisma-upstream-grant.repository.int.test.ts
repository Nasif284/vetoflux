import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import { PrismaUpstreamGrantRepository } from "../../../../src/modules/upstreams/infrastructure/repositories/prisma-upstream-grant.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import {
  USER_A,
  WORKSPACE_A,
  WORKSPACE_B,
  rejectionOf,
  requireUrl,
  rowId,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "../upstreams-seed.ts";

const UPSTREAM_1 = rowId(101);
const UPSTREAM_2 = rowId(102);
const UPSTREAM_B = rowId(190);
const AGENT_ZULU = rowId(301);
const AGENT_ALPHA = rowId(302);
const AGENT_ARCHIVED = rowId(303);
const AGENT_B = rowId(390);

describe("PrismaUpstreamGrantRepository", () => {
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
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");
    await seedAdminUpstream(admin, UPSTREAM_2, WORKSPACE_A, "slack-mcp");
    await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");
  });

  function seedAgent(
    id: string,
    workspaceId: string,
    name: string,
    archived = false,
  ): Promise<number> {
    return admin.$executeRaw`
      INSERT INTO agents (id, workspace_id, name, environment, created_by, updated_by, updated_at,
                          archived_at)
      VALUES (${id}::uuid, ${workspaceId}::uuid, ${name}, 'production', ${USER_A}::uuid,
              ${USER_A}::uuid, now(), ${archived ? new Date() : null}::timestamptz)`;
  }

  function seedGrant(
    id: string,
    workspaceId: string,
    agentId: string,
    upstreamId: string,
  ): Promise<number> {
    return admin.$executeRaw`
      INSERT INTO agent_grants (id, workspace_id, agent_id, upstream_id, tool_scope, updated_at)
      VALUES (${id}::uuid, ${workspaceId}::uuid, ${agentId}::uuid, ${upstreamId}::uuid, 'all',
              now())`;
  }

  function inWorkspaceA<T>(
    work: (repository: PrismaUpstreamGrantRepository) => Promise<T>,
  ): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      work(new PrismaUpstreamGrantRepository(tx)),
    );
  }

  describe("countFor", () => {
    it("counts the grants to the upstream, leaving out archived agents", async () => {
      await seedAgent(AGENT_ZULU, WORKSPACE_A, "zulu");
      await seedAgent(AGENT_ARCHIVED, WORKSPACE_A, "gone", true);
      await seedGrant(rowId(401), WORKSPACE_A, AGENT_ZULU, UPSTREAM_1);
      await seedGrant(rowId(402), WORKSPACE_A, AGENT_ARCHIVED, UPSTREAM_1);

      const count = await inWorkspaceA((repository) =>
        repository.countFor(UpstreamId.create(UPSTREAM_1)),
      );

      expect(count).toBe(1);
    });

    it("counts only the grants to that upstream", async () => {
      await seedAgent(AGENT_ZULU, WORKSPACE_A, "zulu");
      await seedGrant(rowId(401), WORKSPACE_A, AGENT_ZULU, UPSTREAM_2);

      const count = await inWorkspaceA((repository) =>
        repository.countFor(UpstreamId.create(UPSTREAM_1)),
      );

      expect(count).toBe(0);
    });

    it("counts nothing for another workspace's upstream", async () => {
      await seedAgent(AGENT_B, WORKSPACE_B, "bee");
      await seedGrant(rowId(490), WORKSPACE_B, AGENT_B, UPSTREAM_B);

      const count = await inWorkspaceA((repository) =>
        repository.countFor(UpstreamId.create(UPSTREAM_B)),
      );

      expect(count).toBe(0);
    });

    it("fails without a workspace context instead of returning zero", async () => {
      const error = await rejectionOf(
        app.$transaction((tx) =>
          new PrismaUpstreamGrantRepository(tx).countFor(UpstreamId.create(UPSTREAM_1)),
        ),
      );

      expect(String(error)).toMatch(/no workspace context|insufficient_privilege|42501/i);
    });
  });

  describe("grantedAgents", () => {
    it("returns the non-archived agents with a grant, ordered by name", async () => {
      await seedAgent(AGENT_ZULU, WORKSPACE_A, "zulu");
      await seedAgent(AGENT_ALPHA, WORKSPACE_A, "alpha");
      await seedAgent(AGENT_ARCHIVED, WORKSPACE_A, "gone", true);
      await seedGrant(rowId(401), WORKSPACE_A, AGENT_ZULU, UPSTREAM_1);
      await seedGrant(rowId(402), WORKSPACE_A, AGENT_ALPHA, UPSTREAM_1);
      await seedGrant(rowId(403), WORKSPACE_A, AGENT_ARCHIVED, UPSTREAM_1);
      await seedGrant(rowId(404), WORKSPACE_A, AGENT_ALPHA, UPSTREAM_2);

      const agents = await inWorkspaceA((repository) =>
        repository.grantedAgents(UpstreamId.create(UPSTREAM_1)),
      );

      expect(agents).toEqual([
        { agentId: AGENT_ALPHA, agentName: "alpha" },
        { agentId: AGENT_ZULU, agentName: "zulu" },
      ]);
    });

    it("returns an empty list when nothing is granted", async () => {
      const agents = await inWorkspaceA((repository) =>
        repository.grantedAgents(UpstreamId.create(UPSTREAM_1)),
      );

      expect(agents).toEqual([]);
    });

    it("returns nothing for another workspace's upstream", async () => {
      await seedAgent(AGENT_B, WORKSPACE_B, "bee");
      await seedGrant(rowId(490), WORKSPACE_B, AGENT_B, UPSTREAM_B);

      const agents = await inWorkspaceA((repository) =>
        repository.grantedAgents(UpstreamId.create(UPSTREAM_B)),
      );

      expect(agents).toEqual([]);
    });

    it("fails without a workspace context instead of returning an empty list", async () => {
      const error = await rejectionOf(
        app.$transaction((tx) =>
          new PrismaUpstreamGrantRepository(tx).grantedAgents(UpstreamId.create(UPSTREAM_1)),
        ),
      );

      expect(String(error)).toMatch(/no workspace context|insufficient_privilege|42501/i);
    });
  });
});
