import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { GrantableUpstreamKinds } from "../../../../src/modules/agents/domain/enums/grantable-upstream-kind.enum.ts";
import { UpstreamId } from "../../../../src/modules/agents/domain/value-objects/upstream-id.value-object.ts";
import { PrismaGrantableUpstreamRepository } from "../../../../src/modules/agents/infrastructure/repositories/prisma-grantable-upstream.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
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
} from "../../upstreams/upstreams-seed.ts";

const UPSTREAM_REMOTE = rowId(101);
const UPSTREAM_LOCAL = rowId(102);
const UPSTREAM_ARCHIVED = rowId(103);
const UPSTREAM_B = rowId(190);
const UNKNOWN = rowId(199);

describe("PrismaGrantableUpstreamRepository", () => {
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
    await seedAdminUpstream(admin, UPSTREAM_REMOTE, WORKSPACE_A, "github-mcp");
    await seedAdminUpstream(admin, UPSTREAM_LOCAL, WORKSPACE_A, "files-mcp", { kind: "mcp_local" });
    await seedAdminUpstream(admin, UPSTREAM_ARCHIVED, WORKSPACE_A, "old-mcp", { archived: true });
    await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");
  });

  const scopeA = WorkspaceId.create(WORKSPACE_A);

  function inWorkspaceA<T>(
    work: (repository: PrismaGrantableUpstreamRepository) => Promise<T>,
  ): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      work(new PrismaGrantableUpstreamRepository(tx)),
    );
  }

  it("returns the kind and name of an upstream in the workspace", async () => {
    const remote = await inWorkspaceA((repository) =>
      repository.lockForGrant(scopeA, UpstreamId.create(UPSTREAM_REMOTE)),
    );
    const local = await inWorkspaceA((repository) =>
      repository.lockForGrant(scopeA, UpstreamId.create(UPSTREAM_LOCAL)),
    );

    expect(remote).toEqual({ kind: GrantableUpstreamKinds.MCP_REMOTE, name: "github-mcp" });
    expect(local).toEqual({ kind: GrantableUpstreamKinds.MCP_LOCAL, name: "files-mcp" });
  });

  it("returns null for an archived upstream", async () => {
    const found = await inWorkspaceA((repository) =>
      repository.lockForGrant(scopeA, UpstreamId.create(UPSTREAM_ARCHIVED)),
    );

    expect(found).toBeNull();
  });

  it("returns null for an unknown upstream", async () => {
    const found = await inWorkspaceA((repository) =>
      repository.lockForGrant(scopeA, UpstreamId.create(UNKNOWN)),
    );

    expect(found).toBeNull();
  });

  it("returns null for another workspace's upstream, the same answer as for a missing one", async () => {
    const found = await inWorkspaceA((repository) =>
      repository.lockForGrant(scopeA, UpstreamId.create(UPSTREAM_B)),
    );

    expect(found).toBeNull();
  });

  it("fails without a workspace context instead of returning null", async () => {
    const error = await rejectionOf(
      app.$transaction((tx) =>
        new PrismaGrantableUpstreamRepository(tx).lockForGrant(
          scopeA,
          UpstreamId.create(UPSTREAM_REMOTE),
        ),
      ),
    );

    expect(String(error)).toMatch(/no workspace context|insufficient_privilege|42501/i);
  });

  it("the lock blocks a concurrent FOR UPDATE on the upstream until commit", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const hasLock = new Promise<void>((resolve) => {
      locked = resolve;
    });

    const holder = inWorkspaceA(async (repository) => {
      await repository.lockForGrant(scopeA, UpstreamId.create(UPSTREAM_REMOTE));
      locked();
      await gate;
    });
    await hasLock;
    const whileHeld = await rejectionOf(
      withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, async (tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '300ms'`;
        return tx.$queryRaw`SELECT id FROM upstreams WHERE id = ${UPSTREAM_REMOTE}::uuid FOR UPDATE`;
      }),
    );
    release();
    await holder;
    const afterCommit = await withWorkspace(
      app,
      { workspaceId: WORKSPACE_A, userId: USER_A },
      (tx) => tx.$queryRaw`SELECT id FROM upstreams WHERE id = ${UPSTREAM_REMOTE}::uuid FOR UPDATE`,
    );

    expect(String(whileHeld)).toMatch(/lock timeout|55P03/i);
    expect(afterCommit).toHaveLength(1);
  });

  it("two grant locks on the same upstream do not block each other", async () => {
    const results = await Promise.all([
      inWorkspaceA((repository) =>
        repository.lockForGrant(scopeA, UpstreamId.create(UPSTREAM_REMOTE)),
      ),
      inWorkspaceA((repository) =>
        repository.lockForGrant(scopeA, UpstreamId.create(UPSTREAM_REMOTE)),
      ),
    ]);

    expect(results.map((result) => result?.name)).toEqual(["github-mcp", "github-mcp"]);
  });
});
