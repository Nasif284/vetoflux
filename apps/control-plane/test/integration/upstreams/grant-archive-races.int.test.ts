import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { SetAgentGrantUseCase } from "../../../src/modules/agents/application/use-cases/set-agent-grant.use-case.ts";
import { ToolScopes } from "../../../src/modules/agents/domain/enums/tool-scope.enum.ts";
import { PrismaAgentsTransaction } from "../../../src/modules/agents/infrastructure/services/prisma/prisma-agents-transaction.ts";
import { ArchiveUpstreamUseCase } from "../../../src/modules/upstreams/application/use-cases/archive-upstream.use-case.ts";
import { PrismaUpstreamsTransaction } from "../../../src/modules/upstreams/infrastructure/services/prisma/prisma-upstreams-transaction.ts";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { UserId } from "../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { seedAdminAgent } from "../agents/agents-seed.ts";
import { FixedClock } from "../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../fakes/shared/services/sequential-id-generator.ts";
import {
  USER_A,
  WORKSPACE_A,
  requireUrl,
  rowId,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "./upstreams-seed.ts";

const AGENT_1 = rowId(201);
const ROUNDS = 8;

describe("grant and archive races", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let setGrant: SetAgentGrantUseCase;
  let archiveUpstream: ArchiveUpstreamUseCase;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 6 });
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    await seedAdminAgent(admin, AGENT_1, WORKSPACE_A, "support-bot");
    const ids = new SequentialIdGenerator();
    const clock = new FixedClock(new Date("2026-12-21T09:00:00Z"));
    const newId = () => ids.newId();
    setGrant = new SetAgentGrantUseCase({
      transaction: new PrismaAgentsTransaction(app, { newId }),
      ids,
      clock,
    });
    archiveUpstream = new ArchiveUpstreamUseCase({
      transaction: new PrismaUpstreamsTransaction(app, { newId }),
      clock,
    });
  });

  const workspaceId = WorkspaceId.create(WORKSPACE_A);
  const userId = UserId.create(USER_A);

  async function grantCount(upstreamId: string): Promise<number> {
    const rows = await admin.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM agent_grants WHERE upstream_id = ${upstreamId}::uuid`;
    return Number(rows[0]?.n);
  }

  async function isArchived(upstreamId: string): Promise<boolean> {
    const rows = await admin.$queryRaw<{ archivedAt: Date | null }[]>`
      SELECT archived_at AS "archivedAt" FROM upstreams WHERE id = ${upstreamId}::uuid`;
    return rows[0]?.archivedAt !== null;
  }

  it("SetAgentGrant racing ArchiveUpstream: either the grant exists and archive is VF_IN_USE, or the upstream is archived and the grant is 404", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const upstreamId = rowId(700 + round);
      await seedAdminUpstream(admin, upstreamId, WORKSPACE_A, `mcp-${String(round)}`);

      const [granted, archived] = await Promise.allSettled([
        setGrant.execute({
          workspaceId,
          userId,
          ip: null,
          agentId: AGENT_1,
          upstreamId,
          toolScope: ToolScopes.ALL,
        }),
        archiveUpstream.execute({ workspaceId, userId, ip: null, upstreamId }),
      ]);

      if (granted.status === "fulfilled") {
        expect(archived.status).toBe("rejected");
        expect(((archived as PromiseRejectedResult).reason as DomainError).code).toBe(
          ErrorCodes.IN_USE,
        );
        expect(await grantCount(upstreamId)).toBe(1);
        expect(await isArchived(upstreamId)).toBe(false);
      } else {
        expect(archived.status).toBe("fulfilled");
        expect((granted.reason as DomainError).code).toBe(ErrorCodes.NOT_FOUND);
        expect(await grantCount(upstreamId)).toBe(0);
        expect(await isArchived(upstreamId)).toBe(true);
      }
    }
  });

  it("never leaves an archived upstream with a grant", async () => {
    const upstreamId = rowId(799);
    await seedAdminUpstream(admin, upstreamId, WORKSPACE_A, "mcp-final");

    await Promise.allSettled([
      setGrant.execute({
        workspaceId,
        userId,
        ip: null,
        agentId: AGENT_1,
        upstreamId,
        toolScope: ToolScopes.ALL,
      }),
      archiveUpstream.execute({ workspaceId, userId, ip: null, upstreamId }),
    ]);

    expect((await isArchived(upstreamId)) && (await grantCount(upstreamId)) > 0).toBe(false);
  });
});
