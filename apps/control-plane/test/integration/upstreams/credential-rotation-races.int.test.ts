import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { LocalKeyEncryptionKey } from "@vetoflux/crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { AddUpstreamUseCase } from "../../../src/modules/upstreams/application/use-cases/add-upstream.use-case.ts";
import { RotateUpstreamCredentialUseCase } from "../../../src/modules/upstreams/application/use-cases/rotate-upstream-credential.use-case.ts";
import { AuthTypes } from "../../../src/modules/upstreams/domain/enums/auth-type.enum.ts";
import { UpstreamKinds } from "../../../src/modules/upstreams/domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "../../../src/modules/upstreams/domain/enums/upstream-transport.enum.ts";
import { EnvelopeCredentialSealer } from "../../../src/modules/upstreams/infrastructure/services/crypto/envelope-credential-sealer.ts";
import { PrismaUpstreamsTransaction } from "../../../src/modules/upstreams/infrastructure/services/prisma/prisma-upstreams-transaction.ts";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { UserId } from "../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { FixedClock } from "../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../fakes/shared/services/sequential-id-generator.ts";
import { USER_A, WORKSPACE_A, requireUrl, seedUsersAndWorkspaces } from "./upstreams-seed.ts";

const KEK = new LocalKeyEncryptionKey("local-test-1", new Uint8Array(32).fill(5));

interface ICredentialRow {
  version: number;
  isCurrent: boolean;
}

describe("credential rotation races", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let addUpstream: AddUpstreamUseCase;
  let rotate: RotateUpstreamCredentialUseCase;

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
    const ids = new SequentialIdGenerator();
    const clock = new FixedClock(new Date("2026-12-21T09:00:00Z"));
    const sealer = new EnvelopeCredentialSealer(KEK);
    const transaction = new PrismaUpstreamsTransaction(app, { newId: () => ids.newId() });
    addUpstream = new AddUpstreamUseCase({ transaction, sealer, ids, clock });
    rotate = new RotateUpstreamCredentialUseCase({ transaction, sealer, clock });
  });

  const workspaceId = WorkspaceId.create(WORKSPACE_A);
  const userId = UserId.create(USER_A);

  async function addBearerUpstream(): Promise<string> {
    const created = await addUpstream.execute({
      workspaceId,
      userId,
      ip: null,
      name: "github-mcp",
      kind: UpstreamKinds.MCP_REMOTE,
      baseUrl: "https://mcp.example.com/v1",
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      credential: { secret: "sk-live-first-secret-0001" },
    });
    return created.id;
  }

  function rotateTo(upstreamId: string, secret: string) {
    return rotate.execute({
      workspaceId,
      userId,
      ip: null,
      upstreamId,
      authType: AuthTypes.BEARER,
      credential: { secret },
    });
  }

  it("two parallel rotations: one current row, the loser gets VF_VERSION_CONFLICT", async () => {
    const upstreamId = await addBearerUpstream();

    const outcomes = await Promise.allSettled([
      rotateTo(upstreamId, "sk-live-second-secret-0002"),
      rotateTo(upstreamId, "sk-live-third-secret-0003"),
    ]);

    const rejected = outcomes.filter((outcome) => outcome.status === "rejected");
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason: unknown = rejected[0]?.reason;
    expect(reason).toBeInstanceOf(DomainError);
    expect((reason as DomainError).code).toBe(ErrorCodes.VERSION_CONFLICT);

    const rows = await admin.$queryRaw<ICredentialRow[]>`
      SELECT credential_version AS version, is_current AS "isCurrent"
      FROM upstream_credentials ORDER BY credential_version`;
    expect(rows).toEqual([
      { version: 1, isCurrent: false },
      { version: 2, isCurrent: true },
    ]);
  });

  it("records one credential.rotated event for the winner only", async () => {
    const upstreamId = await addBearerUpstream();

    await Promise.allSettled([
      rotateTo(upstreamId, "sk-live-second-secret-0002"),
      rotateTo(upstreamId, "sk-live-third-secret-0003"),
    ]);

    const events = await admin.$queryRaw<{ eventType: string }[]>`
      SELECT event_type AS "eventType" FROM outbox_events ORDER BY created_at, id`;
    expect(events.map((event) => event.eventType).sort()).toEqual([
      "credential.rotated",
      "upstream.created",
    ]);
  });

  it("a rotation after the race succeeds and moves to version 3", async () => {
    const upstreamId = await addBearerUpstream();
    await Promise.allSettled([
      rotateTo(upstreamId, "sk-live-second-secret-0002"),
      rotateTo(upstreamId, "sk-live-third-secret-0003"),
    ]);

    const summary = await rotateTo(upstreamId, "sk-live-fourth-secret-0004");

    expect(summary.credentialVersion).toBe(3);
  });
});
