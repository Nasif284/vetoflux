import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { decodeConfigChanged } from "@vetoflux/events";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { CredentialVersion } from "../../../../src/modules/upstreams/domain/entities/credential-version.entity.ts";
import { ConfigChangeEntityTypes } from "../../../../src/modules/upstreams/domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../../../src/modules/upstreams/domain/enums/config-change-event-type.enum.ts";
import { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import { PrismaUpstreamsTransaction } from "../../../../src/modules/upstreams/infrastructure/services/prisma/prisma-upstreams-transaction.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { ConfigPublicationReasons } from "../../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { SequentialIdGenerator } from "../../../fakes/shared/services/sequential-id-generator.ts";
import {
  USER_A,
  USER_B,
  WORKSPACE_A,
  WORKSPACE_B,
  buildUpstream,
  rejectionOf,
  requireUrl,
  rowId,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "../upstreams-seed.ts";

const UPSTREAM_1 = rowId(101);
const UPSTREAM_B = rowId(190);
const SETTINGS = ["app.user_id", "app.workspace_id"] as const;

interface ICountRow {
  n: bigint;
}

describe("PrismaUpstreamsTransaction", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let transaction: PrismaUpstreamsTransaction;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 1 });
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    const ids = new SequentialIdGenerator();
    transaction = new PrismaUpstreamsTransaction(app, { newId: () => ids.newId() });
  });

  const scopeA = { workspaceId: WorkspaceId.create(WORKSPACE_A), userId: UserId.create(USER_A) };

  async function count(table: "upstreams" | "upstream_credentials" | "outbox_events") {
    const rows =
      table === "upstreams"
        ? await admin.$queryRaw<ICountRow[]>`SELECT count(*) AS n FROM upstreams`
        : table === "upstream_credentials"
          ? await admin.$queryRaw<ICountRow[]>`SELECT count(*) AS n FROM upstream_credentials`
          : await admin.$queryRaw<ICountRow[]>`SELECT count(*) AS n FROM outbox_events`;
    return rows[0]?.n;
  }

  function aCredential() {
    return {
      workspaceId: WorkspaceId.create(WORKSPACE_A),
      upstreamId: UpstreamId.create(UPSTREAM_1),
      sealed: {
        ciphertext: new Uint8Array(40).fill(1),
        nonce: new Uint8Array(12).fill(2),
        wrappedDek: new Uint8Array(60).fill(3),
        kekId: "local-test-1",
      },
      metadata: CredentialVersion.create({
        version: 1,
        hint: "1234",
        kekId: "local-test-1",
        createdAt: new Date("2026-12-21T09:00:00Z"),
      }),
    };
  }

  function aChange(configVersion = 0n) {
    return {
      workspaceId: WorkspaceId.create(WORKSPACE_A),
      eventType: ConfigChangeEventTypes.UPSTREAM_CREATED,
      entityType: ConfigChangeEntityTypes.UPSTREAM,
      entityId: UPSTREAM_1,
      entityNameAtEvent: "github-mcp",
      actorUserId: UserId.create(USER_A),
      actorIp: null,
      changedFields: [],
      summary: "Upstream created.",
      occurredAt: new Date("2026-12-21T09:00:00Z"),
      configVersion,
    };
  }

  async function publicationState() {
    const rows = await admin.$queryRaw<{ configVersion: bigint; reason: string }[]>`
      SELECT config_version AS "configVersion", reason FROM config_publications`;
    const workspaces = await admin.$queryRaw<{ configVersion: bigint }[]>`
      SELECT config_version AS "configVersion" FROM workspaces WHERE id = ${WORKSPACE_A}::uuid`;
    return { rows, workspaceVersion: workspaces[0]?.configVersion };
  }

  async function eventVersions(): Promise<bigint[]> {
    const events = await admin.$queryRaw<{ payload: Uint8Array }[]>`
      SELECT payload FROM outbox_events`;
    return events.map((event) => decodeConfigChanged(new Uint8Array(event.payload)).configVersion);
  }

  it("hands out all five repositories on the same transaction", async () => {
    await transaction.asWorkspace(scopeA, async (repositories) => {
      await repositories.upstreams.insert(buildUpstream({ id: UPSTREAM_1, authType: "bearer" }));
      await repositories.credentials.insert(aCredential());
      await repositories.configChanges.record(aChange());
      expect(await repositories.grants.countFor(UpstreamId.create(UPSTREAM_1))).toBe(0);
    });

    expect(await count("upstreams")).toBe(1n);
    expect(await count("upstream_credentials")).toBe(1n);
    expect(await count("outbox_events")).toBe(1n);
  });

  it("sets the workspace context, so another workspace's upstream is invisible", async () => {
    await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");

    const found = await transaction.asWorkspace(scopeA, (repositories) =>
      repositories.upstreams.findById(
        WorkspaceId.create(WORKSPACE_B),
        UpstreamId.create(UPSTREAM_B),
      ),
    );

    expect(found).toBeNull();
  });

  it("sets the user context, so created_by of a credential is the scope's user", async () => {
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");

    await transaction.asWorkspace(
      { workspaceId: WorkspaceId.create(WORKSPACE_A), userId: UserId.create(USER_B) },
      (repositories) => repositories.credentials.insert(aCredential()),
    );

    const rows = await admin.$queryRaw<{ createdBy: string }[]>`
      SELECT created_by::text AS "createdBy" FROM upstream_credentials`;
    expect(rows[0]?.createdBy).toBe(USER_B);
  });

  it("rolls back every write and rethrows the same error when the work throws", async () => {
    const failure = new DomainError(ErrorCodes.CONFLICT, "boom");

    const error = await rejectionOf(
      transaction.asWorkspace(scopeA, async (repositories) => {
        await repositories.upstreams.insert(buildUpstream({ id: UPSTREAM_1, authType: "bearer" }));
        await repositories.credentials.insert(aCredential());
        await repositories.configChanges.record(aChange());
        throw failure;
      }),
    );

    expect(error).toBe(failure);
    expect(await count("upstreams")).toBe(0n);
    expect(await count("upstream_credentials")).toBe(0n);
    expect(await count("outbox_events")).toBe(0n);
  });

  it("commits the upstreams, the publication request and its event together", async () => {
    await transaction.asWorkspace(scopeA, async (repositories) => {
      await repositories.upstreams.insert(buildUpstream({ id: UPSTREAM_1, authType: "bearer" }));
      const version = await repositories.configPublications.request(
        ConfigPublicationReasons.UPSTREAM_CHANGED,
      );
      await repositories.configChanges.record(aChange(version));
    });

    expect(await count("upstreams")).toBe(1n);
    expect(await publicationState()).toStrictEqual({
      rows: [{ configVersion: 1n, reason: ConfigPublicationReasons.UPSTREAM_CHANGED }],
      workspaceVersion: 1n,
    });
    expect(await eventVersions()).toStrictEqual([1n]);
  });

  it("rolls back the upstreams, the version bump, the pending row and the event", async () => {
    const failure = new Error("boom after the request");

    const error = await rejectionOf(
      transaction.asWorkspace(scopeA, async (repositories) => {
        await repositories.upstreams.insert(buildUpstream({ id: UPSTREAM_1, authType: "bearer" }));
        const version = await repositories.configPublications.request(
          ConfigPublicationReasons.UPSTREAM_CHANGED,
        );
        await repositories.configChanges.record(aChange(version));
        throw failure;
      }),
    );

    expect(error).toBe(failure);
    expect(await count("upstreams")).toBe(0n);
    expect(await publicationState()).toStrictEqual({ rows: [], workspaceVersion: 0n });
    expect(await eventVersions()).toStrictEqual([]);
  });

  it("returns what the work returns", async () => {
    const result = await transaction.asWorkspace(scopeA, () => Promise.resolve("done"));

    expect(result).toBe("done");
  });

  it("leaves no workspace or user context on the connection afterwards", async () => {
    await transaction.asWorkspace(scopeA, () => Promise.resolve());

    for (const setting of SETTINGS) {
      const rows = await app.$queryRaw<{ value: string | null }[]>`
        SELECT NULLIF(current_setting(${setting}, true), '') AS value`;
      expect(rows[0]?.value).toBeNull();
    }
  });
});
