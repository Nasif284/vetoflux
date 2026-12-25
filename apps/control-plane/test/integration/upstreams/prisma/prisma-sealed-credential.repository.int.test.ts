import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { PrismaSealedCredentialRepository } from "../../../../src/modules/upstreams/infrastructure/repositories/prisma-sealed-credential.repository.ts";
import { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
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
} from "../upstreams-seed.ts";

const UPSTREAM_1 = rowId(101);
const UPSTREAM_B = rowId(190);

describe("PrismaSealedCredentialRepository", () => {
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
  });

  // Every stored byte and the key id follow the version, so a wrong row shows.
  function seedCredential(
    workspaceId: string,
    upstreamId: string,
    version: number,
    isCurrent: boolean,
  ): Promise<number> {
    const byte = 10 + version;
    return admin.$executeRaw`
      INSERT INTO upstream_credentials (id, workspace_id, upstream_id, credential_version,
                                        ciphertext, nonce, wrapped_dek, kek_id, is_current,
                                        credential_hint, created_by)
      VALUES (${rowId(200 + version)}::uuid, ${workspaceId}::uuid, ${upstreamId}::uuid,
              ${version}, ${Buffer.alloc(32, byte)}::bytea, ${Buffer.alloc(12, byte)}::bytea,
              ${Buffer.alloc(60, byte)}::bytea, ${`local-test-${String(version)}`},
              ${isCurrent}, '1234', ${USER_A}::uuid)`;
  }

  function currentFor(upstreamId: string) {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      new PrismaSealedCredentialRepository(tx).currentFor(UpstreamId.create(upstreamId)),
    );
  }

  it("returns the version and sealed bytes of the current version only", async () => {
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");
    await seedCredential(WORKSPACE_A, UPSTREAM_1, 1, false);
    await seedCredential(WORKSPACE_A, UPSTREAM_1, 2, true);

    const found = await currentFor(UPSTREAM_1);

    expect(found?.version).toBe(2);
    expect(found?.sealed.kekId).toBe("local-test-2");
    expect(Buffer.from(found?.sealed.ciphertext ?? [])).toEqual(Buffer.alloc(32, 12));
    expect(Buffer.from(found?.sealed.nonce ?? [])).toEqual(Buffer.alloc(12, 12));
    expect(Buffer.from(found?.sealed.wrappedDek ?? [])).toEqual(Buffer.alloc(60, 12));
  });

  it("returns null for an upstream without a credential", async () => {
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");

    expect(await currentFor(UPSTREAM_1)).toBeNull();
  });

  it("returns null for an archived upstream", async () => {
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "old-mcp", { archived: true });
    await seedCredential(WORKSPACE_A, UPSTREAM_1, 1, true);

    expect(await currentFor(UPSTREAM_1)).toBeNull();
  });

  it("returns null for another workspace's upstream", async () => {
    await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");
    await seedCredential(WORKSPACE_B, UPSTREAM_B, 1, true);

    expect(await currentFor(UPSTREAM_B)).toBeNull();
  });
});
