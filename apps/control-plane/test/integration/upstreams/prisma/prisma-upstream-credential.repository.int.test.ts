import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { NewCredentialVersion } from "../../../../src/modules/upstreams/application/ports/repositories/upstream-credential.repository.port.ts";
import { CredentialVersion } from "../../../../src/modules/upstreams/domain/entities/credential-version.entity.ts";
import { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import { PrismaUpstreamCredentialRepository } from "../../../../src/modules/upstreams/infrastructure/repositories/prisma-upstream-credential.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import { SequentialIdGenerator } from "../../../fakes/shared/services/sequential-id-generator.ts";
import {
  USER_A,
  USER_B,
  WORKSPACE_A,
  WORKSPACE_B,
  rejectionOf,
  requireUrl,
  rowId,
  seedAdminCredential,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "../upstreams-seed.ts";

const UPSTREAM_1 = rowId(101);
const UPSTREAM_B = rowId(190);
const CREATED_AT = new Date("2026-12-21T09:00:00Z");

interface StoredCredential {
  id: string;
  workspaceId: string;
  upstreamId: string;
  version: number;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrappedDek: Uint8Array;
  kekId: string;
  isCurrent: boolean;
  hint: string;
  createdBy: string | null;
}

function aNewVersion(
  version: number,
  overrides: { workspaceId?: string; upstreamId?: string; hint?: string } = {},
): NewCredentialVersion {
  return {
    workspaceId: WorkspaceId.create(overrides.workspaceId ?? WORKSPACE_A),
    upstreamId: UpstreamId.create(overrides.upstreamId ?? UPSTREAM_1),
    sealed: {
      ciphertext: new Uint8Array(40).fill(version),
      nonce: new Uint8Array(12).fill(version + 10),
      wrappedDek: new Uint8Array(60).fill(version + 20),
      kekId: "local-test-1",
    },
    metadata: CredentialVersion.create({
      version,
      hint: overrides.hint ?? "1234",
      kekId: "local-test-1",
      createdAt: CREATED_AT,
    }),
  };
}

describe("PrismaUpstreamCredentialRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let ids: SequentialIdGenerator;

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
    await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");
    ids = new SequentialIdGenerator();
  });

  function inWorkspace<T>(
    workspaceId: string,
    work: (repository: PrismaUpstreamCredentialRepository) => Promise<T>,
    userId = USER_A,
  ): Promise<T> {
    return withWorkspace(app, { workspaceId, userId }, (tx) =>
      work(new PrismaUpstreamCredentialRepository(tx, { newId: () => ids.newId() })),
    );
  }

  function inWorkspaceA<T>(
    work: (repository: PrismaUpstreamCredentialRepository) => Promise<T>,
  ): Promise<T> {
    return inWorkspace(WORKSPACE_A, work);
  }

  // The admin login reads the secret columns; the app login cannot.
  function storedRows(): Promise<StoredCredential[]> {
    return admin.$queryRaw<StoredCredential[]>`
      SELECT id::text AS id, workspace_id::text AS "workspaceId", upstream_id::text AS "upstreamId",
             credential_version AS version, ciphertext, nonce, wrapped_dek AS "wrappedDek",
             kek_id AS "kekId", is_current AS "isCurrent", credential_hint AS hint,
             created_by::text AS "createdBy"
      FROM upstream_credentials ORDER BY credential_version`;
  }

  describe("insert", () => {
    it("stores the sealed bytes, kek id, hint, version and a generated id, as current", async () => {
      await inWorkspaceA((repository) => repository.insert(aNewVersion(1, { hint: "wxyz" })));

      const [row, ...rest] = await storedRows();

      expect(rest).toEqual([]);
      expect(row?.id).toBe(ids.issued[0]);
      expect(row?.workspaceId).toBe(WORKSPACE_A);
      expect(row?.upstreamId).toBe(UPSTREAM_1);
      expect(row?.version).toBe(1);
      expect(row?.isCurrent).toBe(true);
      expect(row?.hint).toBe("wxyz");
      expect(row?.kekId).toBe("local-test-1");
      expect(Buffer.from(row?.ciphertext ?? []).equals(Buffer.alloc(40, 1))).toBe(true);
      expect(Buffer.from(row?.nonce ?? []).equals(Buffer.alloc(12, 11))).toBe(true);
      expect(Buffer.from(row?.wrappedDek ?? []).equals(Buffer.alloc(60, 21))).toBe(true);
    });

    it("sets created_by to the user of the transaction", async () => {
      await inWorkspace(WORKSPACE_A, (repository) => repository.insert(aNewVersion(1)), USER_B);

      const [row] = await storedRows();

      expect(row?.createdBy).toBe(USER_B);
    });

    it("runs as s4_app and never needs the secret columns", async () => {
      // s4_app has no SELECT right on ciphertext, nonce or wrapped_dek, so a RETURNING would fail.
      const roles = await withWorkspace(
        app,
        { workspaceId: WORKSPACE_A, userId: USER_A },
        (tx) => tx.$queryRaw<{ role: string }[]>`SELECT current_user::text AS role`,
      );
      expect(roles[0]?.role).toBe("s4_app");

      await inWorkspaceA(async (repository) => {
        await repository.insert(aNewVersion(1));
        await repository.currentFor(UpstreamId.create(UPSTREAM_1));
        await repository.latestFor(UpstreamId.create(UPSTREAM_1));
        await repository.retireCurrent(UpstreamId.create(UPSTREAM_1));
      });

      expect(await storedRows()).toHaveLength(1);
    });

    it("answers a duplicate version with versionConflict", async () => {
      await seedAdminCredential(admin, {
        id: rowId(201),
        workspaceId: WORKSPACE_A,
        upstreamId: UPSTREAM_1,
        version: 1,
        isCurrent: false,
      });

      const error = await rejectionOf(
        inWorkspaceA((repository) => repository.insert(aNewVersion(1))),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe(ErrorCodes.VERSION_CONFLICT);
    });

    it("answers a second current row with versionConflict", async () => {
      await seedAdminCredential(admin, {
        id: rowId(201),
        workspaceId: WORKSPACE_A,
        upstreamId: UPSTREAM_1,
        version: 1,
        isCurrent: true,
      });

      const error = await rejectionOf(
        inWorkspaceA((repository) => repository.insert(aNewVersion(2))),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe(ErrorCodes.VERSION_CONFLICT);
    });

    it("refuses a credential for another workspace than the context", async () => {
      const error = await rejectionOf(
        inWorkspaceA((repository) =>
          repository.insert(aNewVersion(1, { workspaceId: WORKSPACE_B, upstreamId: UPSTREAM_B })),
        ),
      );

      expect(String(error)).toMatch(/row-level security/i);
      expect(await storedRows()).toEqual([]);
    });
  });

  describe("retire then insert", () => {
    it("leaves exactly one current row, the new version", async () => {
      await inWorkspaceA((repository) => repository.insert(aNewVersion(1)));

      await inWorkspaceA(async (repository) => {
        await repository.retireCurrent(UpstreamId.create(UPSTREAM_1));
        await repository.insert(aNewVersion(2));
      });

      const rows = await storedRows();
      expect(rows.map((row) => [row.version, row.isCurrent])).toEqual([
        [1, false],
        [2, true],
      ]);
    });

    it("does nothing when the upstream has no current credential", async () => {
      await inWorkspaceA((repository) => repository.retireCurrent(UpstreamId.create(UPSTREAM_1)));

      expect(await storedRows()).toEqual([]);
    });
  });

  describe("currentFor and latestFor", () => {
    it("return null when the upstream has no credential", async () => {
      const [current, latest] = await inWorkspaceA(async (repository) => [
        await repository.currentFor(UpstreamId.create(UPSTREAM_1)),
        await repository.latestFor(UpstreamId.create(UPSTREAM_1)),
      ]);

      expect(current).toBeNull();
      expect(latest).toBeNull();
    });

    it("return the metadata of the current and of the highest version", async () => {
      await seedAdminCredential(admin, {
        id: rowId(201),
        workspaceId: WORKSPACE_A,
        upstreamId: UPSTREAM_1,
        version: 1,
        isCurrent: false,
        hint: "aaaa",
      });
      await seedAdminCredential(admin, {
        id: rowId(202),
        workspaceId: WORKSPACE_A,
        upstreamId: UPSTREAM_1,
        version: 2,
        isCurrent: true,
        hint: "bbbb",
      });

      const [current, latest] = await inWorkspaceA(async (repository) => [
        await repository.currentFor(UpstreamId.create(UPSTREAM_1)),
        await repository.latestFor(UpstreamId.create(UPSTREAM_1)),
      ]);

      expect(current?.version).toBe(2);
      expect(current?.hint).toBe("bbbb");
      expect(current?.isCurrent).toBe(true);
      expect(current?.kekId).toBe("local-test-1");
      expect(latest?.version).toBe(2);
    });

    it("latestFor returns a retired version when no version is current", async () => {
      await seedAdminCredential(admin, {
        id: rowId(201),
        workspaceId: WORKSPACE_A,
        upstreamId: UPSTREAM_1,
        version: 3,
        isCurrent: false,
      });

      const [current, latest] = await inWorkspaceA(async (repository) => [
        await repository.currentFor(UpstreamId.create(UPSTREAM_1)),
        await repository.latestFor(UpstreamId.create(UPSTREAM_1)),
      ]);

      expect(current).toBeNull();
      expect(latest?.version).toBe(3);
      expect(latest?.isCurrent).toBe(false);
    });

    it("never show workspace A the credentials of workspace B", async () => {
      await seedAdminCredential(admin, {
        id: rowId(290),
        workspaceId: WORKSPACE_B,
        upstreamId: UPSTREAM_B,
        version: 1,
        isCurrent: true,
      });

      const [current, latest] = await inWorkspaceA(async (repository) => [
        await repository.currentFor(UpstreamId.create(UPSTREAM_B)),
        await repository.latestFor(UpstreamId.create(UPSTREAM_B)),
      ]);

      expect(current).toBeNull();
      expect(latest).toBeNull();
    });

    it("retireCurrent leaves another workspace's current credential alone", async () => {
      await seedAdminCredential(admin, {
        id: rowId(290),
        workspaceId: WORKSPACE_B,
        upstreamId: UPSTREAM_B,
        version: 1,
        isCurrent: true,
      });

      await inWorkspaceA((repository) => repository.retireCurrent(UpstreamId.create(UPSTREAM_B)));

      const [row] = await storedRows();
      expect(row?.isCurrent).toBe(true);
    });
  });
});
