import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { IToolsTransactionRepositories } from "../../../../src/modules/upstreams/application/ports/services/tools-transaction.port.ts";
import { CredentialVersion } from "../../../../src/modules/upstreams/domain/entities/credential-version.entity.ts";
import { ConfigChangeEntityTypes } from "../../../../src/modules/upstreams/domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../../../src/modules/upstreams/domain/enums/config-change-event-type.enum.ts";
import { ToolChangeDetectors } from "../../../../src/modules/upstreams/domain/enums/tool-change-detector.enum.ts";
import { ToolChangeTypes } from "../../../../src/modules/upstreams/domain/enums/tool-change-type.enum.ts";
import { ToolId } from "../../../../src/modules/upstreams/domain/value-objects/tool-id.value-object.ts";
import { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import { PrismaToolsTransaction } from "../../../../src/modules/upstreams/infrastructure/services/prisma/prisma-tools-transaction.ts";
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
import { buildFingerprint, buildTool, fingerprintId, toolId } from "../tools-seed.ts";

const UPSTREAM_1 = rowId(101);
const UPSTREAM_B = rowId(190);
const TOOL_1 = toolId(1);
const SETTINGS = ["app.user_id", "app.workspace_id"] as const;
const NOW = new Date("2026-12-24T09:00:00Z");

const workspaceA = WorkspaceId.create(WORKSPACE_A);
const scopeA = { workspaceId: workspaceA, userId: UserId.create(USER_A) };

interface IWritten {
  upstreams: bigint;
  credentials: bigint;
  tools: bigint;
  fingerprints: bigint;
  publications: bigint;
  events: bigint;
}

const NOTHING: IWritten = {
  upstreams: 0n,
  credentials: 0n,
  tools: 0n,
  fingerprints: 0n,
  publications: 0n,
  events: 0n,
};

describe("PrismaToolsTransaction", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let transaction: PrismaToolsTransaction;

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
    transaction = new PrismaToolsTransaction(app, { newId: () => ids.newId() });
  });

  async function written(): Promise<IWritten | undefined> {
    const rows = await admin.$queryRaw<IWritten[]>`
      SELECT (SELECT count(*) FROM upstreams) AS upstreams,
             (SELECT count(*) FROM upstream_credentials) AS credentials,
             (SELECT count(*) FROM tools) AS tools,
             (SELECT count(*) FROM tool_fingerprints) AS fingerprints,
             (SELECT count(*) FROM config_publications) AS publications,
             (SELECT count(*) FROM outbox_events) AS events`;
    return rows[0];
  }

  // Uses all eight repositories; the last read sees the credential only inside this transaction.
  async function writeEverything(repositories: IToolsTransactionRepositories): Promise<void> {
    const upstreamId = UpstreamId.create(UPSTREAM_1);
    await repositories.upstreams.insert(buildUpstream({ id: UPSTREAM_1, authType: "bearer" }));
    await repositories.credentials.insert({
      workspaceId: workspaceA,
      upstreamId,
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
        createdAt: NOW,
      }),
    });
    const fingerprint = buildFingerprint({ id: fingerprintId(1), toolId: TOOL_1 });
    await repositories.tools.insert(workspaceA, [buildTool(fingerprint, UPSTREAM_1)]);
    await repositories.fingerprints.insert(workspaceA, [fingerprint]);
    const configVersion = await repositories.configPublications.request(
      ConfigPublicationReasons.TOOL_CHANGED,
    );
    await repositories.configChanges.record({
      workspaceId: workspaceA,
      eventType: ConfigChangeEventTypes.TOOL_UPDATED,
      entityType: ConfigChangeEntityTypes.TOOL,
      entityId: TOOL_1,
      entityNameAtEvent: "search",
      actorUserId: scopeA.userId,
      actorIp: null,
      changedFields: [],
      summary: "Tool updated.",
      occurredAt: NOW,
      configVersion,
    });
    const change = {
      workspaceId: workspaceA,
      changeType: ToolChangeTypes.DISCOVERED,
      toolId: ToolId.create(TOOL_1),
      toolName: "search",
      upstreamId,
      upstreamNameAtEvent: "github-mcp",
      oldHashes: null,
      newHashes: fingerprint.hashes,
      detectedBy: ToolChangeDetectors.SYNC_JOB,
      actorUserId: null,
      actorIp: null,
      toolHeld: true,
      occurredAt: NOW,
      configVersion,
    };
    await repositories.toolChanges.record([change]);
    const sealed = await repositories.sealedCredentials.currentFor(upstreamId);
    expect(sealed?.version).toBe(1);
  }

  it("commits the writes of all eight repositories together", async () => {
    await transaction.asWorkspace(scopeA, writeEverything);

    expect(await written()).toEqual({
      upstreams: 1n,
      credentials: 1n,
      tools: 1n,
      fingerprints: 1n,
      publications: 1n,
      events: 2n,
    });
  });

  it("rolls back the tool, fingerprint, publication and events, and rethrows", async () => {
    const failure = new DomainError(ErrorCodes.CONFLICT, "boom");

    const error = await rejectionOf(
      transaction.asWorkspace(scopeA, async (repositories) => {
        await writeEverything(repositories);
        throw failure;
      }),
    );

    expect(error).toBe(failure);
    expect(await written()).toEqual(NOTHING);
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

  it("sets the user context, so the publication is in the scope's user's name", async () => {
    await transaction.asWorkspace(
      { workspaceId: workspaceA, userId: UserId.create(USER_B) },
      (repositories) =>
        repositories.configPublications.request(ConfigPublicationReasons.TOOL_CHANGED),
    );

    const rows = await admin.$queryRaw<{ publishedBy: string }[]>`
      SELECT published_by::text AS "publishedBy" FROM config_publications`;
    expect(rows[0]?.publishedBy).toBe(USER_B);
  });

  it("returns what the work returns and leaves no context on the connection", async () => {
    const result = await transaction.asWorkspace(scopeA, () => Promise.resolve("done"));

    expect(result).toBe("done");
    for (const setting of SETTINGS) {
      const rows = await app.$queryRaw<{ value: string | null }[]>`
        SELECT NULLIF(current_setting(${setting}, true), '') AS value`;
      expect(rows[0]?.value).toBeNull();
    }
  });
});
