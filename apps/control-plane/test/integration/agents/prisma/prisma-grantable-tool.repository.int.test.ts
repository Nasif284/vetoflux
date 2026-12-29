import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { UpstreamId } from "../../../../src/modules/agents/domain/value-objects/upstream-id.value-object.ts";
import { PrismaGrantableToolRepository } from "../../../../src/modules/agents/infrastructure/repositories/prisma-grantable-tool.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import {
  USER_A,
  WORKSPACE_A,
  WORKSPACE_B,
  requireUrl,
  rowId,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "../../upstreams/upstreams-seed.ts";
import {
  fingerprintId,
  seedAdminTool,
  toolId,
  type ISeedTool,
} from "../../upstreams/tools-seed.ts";

const UPSTREAM_1 = rowId(101);
const UPSTREAM_2 = rowId(102);
const UPSTREAM_B = rowId(190);

describe("PrismaGrantableToolRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"));
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");
    await seedAdminUpstream(admin, UPSTREAM_2, WORKSPACE_A, "jira-mcp");
    await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");
  });

  function seed(n: number, name: string, options: Partial<ISeedTool> = {}): Promise<void> {
    return seedAdminTool(admin, {
      id: toolId(n),
      upstreamId: UPSTREAM_1,
      fingerprintId: fingerprintId(n),
      name,
      ...options,
    });
  }

  function missingNames(names: string[], upstreamId: string = UPSTREAM_1): Promise<string[]> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      new PrismaGrantableToolRepository(tx).missingNames(UpstreamId.create(upstreamId), names),
    );
  }

  it("returns the missing names in the order they were asked", async () => {
    await seed(1, "search");

    expect(await missingNames(["zeta", "search", "alpha"])).toEqual(["zeta", "alpha"]);
  });

  it("counts held, disabled and active tools as existing", async () => {
    await seed(1, "held_one");
    await seed(2, "disabled_one", { disabled: true });
    await seed(3, "active_one", { approved: true });

    expect(await missingNames(["held_one", "disabled_one", "active_one"])).toEqual([]);
  });

  it("counts archived, other-upstream and other-workspace tools as missing", async () => {
    await seed(1, "archived_one", { archived: true });
    await seed(2, "elsewhere_one", { upstreamId: UPSTREAM_2 });
    await seed(3, "foreign_one", { workspaceId: WORKSPACE_B, upstreamId: UPSTREAM_B });

    expect(await missingNames(["archived_one", "elsewhere_one", "foreign_one"])).toEqual([
      "archived_one",
      "elsewhere_one",
      "foreign_one",
    ]);
    expect(await missingNames(["foreign_one"], UPSTREAM_B)).toEqual(["foreign_one"]);
  });

  it("returns an empty list for an empty list", async () => {
    expect(await missingNames([])).toEqual([]);
  });
});
