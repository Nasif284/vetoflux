import { LocalKeyEncryptionKey, openEnvelope, type Envelope } from "@vetoflux/crypto";
import { inspect } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { AddUpstreamUseCase } from "../../../../src/modules/upstreams/application/use-cases/add-upstream.use-case.ts";
import { AuthTypes } from "../../../../src/modules/upstreams/domain/enums/auth-type.enum.ts";
import { UpstreamKinds } from "../../../../src/modules/upstreams/domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "../../../../src/modules/upstreams/domain/enums/upstream-transport.enum.ts";
import { CredentialBinding } from "../../../../src/modules/upstreams/domain/value-objects/credential-binding.value-object.ts";
import { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import { EnvelopeCredentialSealer } from "../../../../src/modules/upstreams/infrastructure/services/crypto/envelope-credential-sealer.ts";
import { PrismaUpstreamsTransaction } from "../../../../src/modules/upstreams/infrastructure/services/prisma/prisma-upstreams-transaction.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { FixedClock } from "../../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../fakes/shared/services/sequential-id-generator.ts";
import {
  USER_A,
  WORKSPACE_A,
  WORKSPACE_B,
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
} from "../upstreams-seed.ts";

const KEK = new LocalKeyEncryptionKey("local-test-1", new Uint8Array(32).fill(5));
const SECRET = "sk-live-super-secret-1234";

interface StoredRow {
  [column: string]: unknown;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrappedDek: Uint8Array;
  kekId: string;
}

describe("EnvelopeCredentialSealer with the stored row", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let upstreamId: string;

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
    const ids = new SequentialIdGenerator();
    const addUpstream = new AddUpstreamUseCase({
      transaction: new PrismaUpstreamsTransaction(app, { newId: () => ids.newId() }),
      sealer: new EnvelopeCredentialSealer(KEK),
      ids,
      clock: new FixedClock(new Date("2026-12-21T09:00:00Z")),
    });
    const created = await addUpstream.execute({
      workspaceId: WorkspaceId.create(WORKSPACE_A),
      userId: UserId.create(USER_A),
      ip: null,
      name: "github-mcp",
      kind: UpstreamKinds.MCP_REMOTE,
      baseUrl: "https://mcp.example.com/v1",
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      credential: { secret: SECRET },
    });
    upstreamId = created.id;
  });

  // Read with the admin login: s4_app cannot select these columns.
  async function storedRow(): Promise<StoredRow> {
    const rows = await admin.$queryRaw<StoredRow[]>`
      SELECT *, wrapped_dek AS "wrappedDek", kek_id AS "kekId" FROM upstream_credentials`;
    expect(rows).toHaveLength(1);
    const [row] = rows;
    if (row === undefined) {
      throw new Error("expected one credential row");
    }
    return row;
  }

  function envelopeOf(row: StoredRow): Envelope {
    return {
      ciphertext: new Uint8Array(row.ciphertext),
      nonce: new Uint8Array(row.nonce),
      wrappedDek: new Uint8Array(row.wrappedDek),
      kekId: row.kekId,
    };
  }

  function associatedData(overrides: {
    workspaceId?: string;
    upstreamId?: string;
    version?: number;
  }) {
    return CredentialBinding.create({
      workspaceId: WorkspaceId.create(overrides.workspaceId ?? WORKSPACE_A),
      upstreamId: UpstreamId.create(overrides.upstreamId ?? upstreamId),
      version: overrides.version ?? 1,
    }).associatedData();
  }

  it("EnvelopeCredentialSealer: the stored row opens with openEnvelope and the right binding", async () => {
    const row = await storedRow();

    const opened = await openEnvelope(KEK, envelopeOf(row), associatedData({}));

    expect(opened).not.toBeNull();
    expect(JSON.parse(new TextDecoder().decode(opened ?? new Uint8Array()))).toEqual({
      secret: SECRET,
    });
    expect(row.kekId).toBe("local-test-1");
  });

  it("EnvelopeCredentialSealer: the row fails to open with another upstream id", async () => {
    const envelope = envelopeOf(await storedRow());

    const opened = await openEnvelope(KEK, envelope, associatedData({ upstreamId: rowId(999) }));

    expect(opened).toBeNull();
  });

  it("EnvelopeCredentialSealer: the row fails to open with another workspace id", async () => {
    const envelope = envelopeOf(await storedRow());

    const opened = await openEnvelope(KEK, envelope, associatedData({ workspaceId: WORKSPACE_B }));

    expect(opened).toBeNull();
  });

  it("EnvelopeCredentialSealer: the row fails to open with another version", async () => {
    const envelope = envelopeOf(await storedRow());

    const opened = await openEnvelope(KEK, envelope, associatedData({ version: 2 }));

    expect(opened).toBeNull();
  });

  it("EnvelopeCredentialSealer: no column of the row contains the plaintext bytes", async () => {
    const row = await storedRow();
    const plaintext = Buffer.from(SECRET, "utf8");

    for (const [column, value] of Object.entries(row)) {
      const bytes =
        value instanceof Uint8Array ? Buffer.from(value) : Buffer.from(inspect(value), "utf8");
      expect(bytes.includes(plaintext), `column ${column}`).toBe(false);
    }
  });
});
