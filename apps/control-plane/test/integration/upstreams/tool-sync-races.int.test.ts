import { DomainError, ErrorCodes, isDomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type {
  ListToolsResult,
  IMcpTarget,
  IUpstreamMcpClient,
} from "../../../src/modules/upstreams/application/ports/services/upstream-mcp-client.port.ts";
import { ArchiveUpstreamUseCase } from "../../../src/modules/upstreams/application/use-cases/archive-upstream.use-case.ts";
import { ApproveToolFingerprintUseCase } from "../../../src/modules/upstreams/application/use-cases/tools/approve-tool-fingerprint.use-case.ts";
import { SyncUpstreamToolsUseCase } from "../../../src/modules/upstreams/application/use-cases/tools/sync-upstream-tools.use-case.ts";
import { ToolFingerprintStatuses } from "../../../src/modules/upstreams/domain/enums/tool-fingerprint-status.enum.ts";
import { ToolStatuses } from "../../../src/modules/upstreams/domain/enums/tool-status.enum.ts";
import type { UpstreamCredential } from "../../../src/modules/upstreams/domain/value-objects/upstream-credential.value-object.ts";
import { PrismaToolsTransaction } from "../../../src/modules/upstreams/infrastructure/services/prisma/prisma-tools-transaction.ts";
import { PrismaUpstreamsTransaction } from "../../../src/modules/upstreams/infrastructure/services/prisma/prisma-upstreams-transaction.ts";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { UserId } from "../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { FixedClock } from "../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../fakes/shared/services/sequential-id-generator.ts";
import { FakeConnectionSlots } from "../../fakes/upstreams/services/fake-connection-slots.ts";
import { FakeConnectionRateLimiter } from "../../fakes/upstreams/services/fake-connection-rate-limiter.ts";
import { FakeCredentialOpener } from "../../fakes/upstreams/services/fake-credential-opener.ts";
import { FakeToolFingerprinter } from "../../fakes/upstreams/services/fake-tool-fingerprinter.ts";
import { ScriptedMcpClient } from "../../fakes/upstreams/services/scripted-mcp-client.ts";
import {
  USER_A,
  WORKSPACE_A,
  requireUrl,
  rowId,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "./upstreams-seed.ts";

const ROUNDS = 6;
const MANY = 1000;

const workspaceId = WorkspaceId.create(WORKSPACE_A);
const userId = UserId.create(USER_A);

function listing(names: readonly string[], description = "first definition"): unknown[] {
  return names.map((name) => ({ name, description, inputSchema: { type: "object" } }));
}

// Holds both calls until both have arrived, so both syncs read before either one writes.
class MeetingMcpClient implements IUpstreamMcpClient {
  readonly #inner: IUpstreamMcpClient;
  readonly #bothArrived: Promise<void>;
  #release: () => void = () => undefined;
  #waiting = 0;

  constructor(inner: IUpstreamMcpClient) {
    this.#inner = inner;
    this.#bothArrived = new Promise<void>((resolve) => {
      this.#release = resolve;
    });
  }

  async listTools(
    target: IMcpTarget,
    credential: UpstreamCredential | null,
  ): Promise<ListToolsResult> {
    this.#waiting += 1;
    if (this.#waiting === 2) {
      this.#release();
    }
    await this.#bothArrived;
    return this.#inner.listTools(target, credential);
  }
}

interface IToolState {
  name: string;
  status: string;
  approvedId: string | null;
  approvedStatus: string | null;
  currentDescription: string;
  archivedAt: Date | null;
}

describe("tool sync races", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  const clock = new FixedClock(new Date("2026-12-24T09:00:00Z"));
  let admin: PrismaClient;
  let app: PrismaClient;
  let ids: SequentialIdGenerator;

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
    ids = new SequentialIdGenerator();
  });

  function toolsTransaction(): PrismaToolsTransaction {
    return new PrismaToolsTransaction(app, { newId: () => ids.newId() });
  }

  function syncUseCase(client: IUpstreamMcpClient): SyncUpstreamToolsUseCase {
    return new SyncUpstreamToolsUseCase({
      transaction: toolsTransaction(),
      slots: new FakeConnectionSlots(),
      rateLimiter: new FakeConnectionRateLimiter(),
      opener: new FakeCredentialOpener(),
      client,
      fingerprinter: new FakeToolFingerprinter(),
      ids,
      clock,
    });
  }

  function sync(upstreamId: string, tools: unknown[]) {
    const client = new ScriptedMcpClient();
    client.willList(tools);
    return syncUseCase(client).execute({ workspaceId, userId, upstreamId });
  }

  async function seedUpstream(n: number): Promise<string> {
    const upstreamId = rowId(700 + n);
    await seedAdminUpstream(admin, upstreamId, WORKSPACE_A, `mcp-${String(n)}`);
    return upstreamId;
  }

  function toolsOf(upstreamId: string): Promise<IToolState[]> {
    return admin.$queryRaw<IToolState[]>`
      SELECT t.name, t.status, t.approved_fingerprint_id::text AS "approvedId",
             a.status AS "approvedStatus", c.definition ->> 'description' AS "currentDescription",
             t.archived_at AS "archivedAt"
      FROM tools t
      JOIN tool_fingerprints c ON c.id = t.current_fingerprint_id
      LEFT JOIN tool_fingerprints a ON a.id = t.approved_fingerprint_id
      WHERE t.upstream_id = ${upstreamId}::uuid
      ORDER BY t.name`;
  }

  async function fingerprintCounts(upstreamId: string) {
    const rows = await admin.$queryRaw<{ total: bigint; unique: bigint }[]>`
      SELECT count(*) AS total,
             count(DISTINCT (f.tool_id, f.description_hash, f.schema_hash)) AS "unique"
      FROM tool_fingerprints f JOIN tools t ON t.id = f.tool_id
      WHERE t.upstream_id = ${upstreamId}::uuid`;
    return rows[0];
  }

  // Starts `other` together with the sync, or (odd rounds) just before the sync writes.
  async function race<T>(
    round: number,
    client: ScriptedMcpClient,
    upstreamId: string,
    other: () => Promise<T>,
  ) {
    let started: Promise<T> | undefined;
    const start = () => {
      started = other();
      // The outcome is read below; this only stops an early rejection counting as unhandled.
      started.catch(() => undefined);
    };
    if (round % 2 === 1) {
      client.duringNextCall(() => {
        start();
        return Promise.resolve();
      });
    } else {
      start();
    }
    const syncing = syncUseCase(client).execute({ workspaceId, userId, upstreamId });
    const [synced] = await Promise.allSettled([syncing]);
    const [raced] = await Promise.allSettled([started]);
    return { synced, raced };
  }

  it("adds, changes and archives 1000 tools, each well within the transaction limit", async () => {
    const TRANSACTION_LIMIT_MS = 10_000;
    const upstreamId = await seedUpstream(0);
    const names = Array.from({ length: 1000 }, (_, n) => `tool_${String(n)}`);
    const listed = (description: string) =>
      names.map((name) => ({ name, description, inputSchema: { type: "object" } }));
    const timed = async <T>(work: Promise<T>): Promise<T> => {
      const startedAt = performance.now();
      const result = await work;
      expect(performance.now() - startedAt).toBeLessThan(TRANSACTION_LIMIT_MS);
      return result;
    };

    expect(await timed(sync(upstreamId, listed("one")))).toMatchObject({ added: 1000, held: 1000 });
    clock.advanceSeconds(60);
    expect(await timed(sync(upstreamId, listed("two")))).toMatchObject({ changed: 1000 });
    clock.advanceSeconds(60);
    expect(await timed(sync(upstreamId, []))).toMatchObject({ removed: 1000 });

    expect(await fingerprintCounts(upstreamId)).toEqual({ total: 2000n, unique: 2000n });
    const events = await admin.$queryRaw<{ total: bigint }[]>`
      SELECT count(*) AS total FROM outbox_events WHERE topic = 'vf.tool-changes.v1'`;
    expect(events[0]?.total).toBe(3000n);
  }, 60_000);

  it("two parallel syncs of the same new tools leave one set of tools and fingerprints", async () => {
    const names = ["delete_file", "read_file", "search"];
    for (let round = 0; round < ROUNDS; round += 1) {
      const upstreamId = await seedUpstream(round);
      const scripted = new ScriptedMcpClient();
      scripted.willList(listing(names));
      scripted.willList(listing(names));
      const useCase = syncUseCase(new MeetingMcpClient(scripted));
      const input = { workspaceId, userId, upstreamId };

      const results = await Promise.allSettled([useCase.execute(input), useCase.execute(input)]);

      expect(results.some((result) => result.status === "fulfilled")).toBe(true);
      for (const result of results) {
        if (result.status === "rejected") {
          expect(result.reason).toBeInstanceOf(DomainError);
          expect((result.reason as DomainError).code).toBe(ErrorCodes.VERSION_CONFLICT);
        }
      }
      expect((await toolsOf(upstreamId)).map((tool) => tool.name)).toEqual(names);
      expect(await fingerprintCounts(upstreamId)).toEqual({ total: 3n, unique: 3n });
    }
  });

  it("an approval racing a sync that changes the tool never leaves an unreviewed tool active", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const upstreamId = await seedUpstream(round);
      await sync(upstreamId, listing(["search"]));
      const rows = await admin.$queryRaw<{ toolId: string; fingerprintId: string }[]>`
        SELECT id::text AS "toolId", current_fingerprint_id::text AS "fingerprintId"
        FROM tools WHERE upstream_id = ${upstreamId}::uuid`;
      const [seeded] = rows;
      if (seeded === undefined) {
        throw new Error("expected the first sync to store the tool");
      }
      const approve = new ApproveToolFingerprintUseCase({
        transaction: toolsTransaction(),
        clock,
      });
      const client = new ScriptedMcpClient();
      client.willList(listing(["search"], "changed definition"));

      const { synced, raced } = await race(round, client, upstreamId, () =>
        approve.execute({ workspaceId, userId, ip: null, ...seeded }),
      );

      expect(synced.status).toBe("fulfilled");
      if (raced.status === "rejected") {
        expect(isDomainError(raced.reason)).toBe(true);
      }
      const [tool] = await toolsOf(upstreamId);
      expect(tool?.currentDescription).toBe("changed definition");
      expect(tool?.status).toBe(ToolStatuses.HELD);
      const approved = raced.status === "fulfilled";
      expect(tool?.approvedId).toBe(approved ? seeded.fingerprintId : null);
      expect(tool?.approvedStatus).toBe(approved ? ToolFingerprintStatuses.APPROVED : null);
    }
  });

  it("an archive racing a sync never leaves an archived upstream with a live tool", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const upstreamId = await seedUpstream(round);
      await sync(upstreamId, listing(["search"]));
      const archive = new ArchiveUpstreamUseCase({
        transaction: new PrismaUpstreamsTransaction(app, { newId: () => ids.newId() }),
        clock,
      });
      const client = new ScriptedMcpClient();
      client.willList(listing(["read_file", "search"]));

      const { synced, raced } = await race(round, client, upstreamId, () =>
        archive.execute({ workspaceId, userId, ip: null, upstreamId }),
      );

      expect(raced.status).toBe("fulfilled");
      if (synced.status === "rejected") {
        expect(isDomainError(synced.reason)).toBe(true);
      }
      const live = (await toolsOf(upstreamId)).filter((tool) => tool.archivedAt === null);
      expect(live).toEqual([]);
    }
  });

  // One transaction writes every tool, fingerprint and event, so it must not time out.
  it(`commits a first sync of ${String(MANY)} tools and a second one changing them all`, async () => {
    const upstreamId = await seedUpstream(0);
    const names = Array.from({ length: MANY }, (_, n) => `tool_${String(n)}`);

    const first = await sync(upstreamId, listing(names));
    const second = await sync(upstreamId, listing(names, "changed definition"));

    expect(first.added).toBe(MANY);
    expect(second.changed).toBe(MANY);
    expect(await fingerprintCounts(upstreamId)).toEqual({
      total: BigInt(2 * MANY),
      unique: BigInt(2 * MANY),
    });
  }, 60_000);

  it(`archives an upstream together with its ${String(MANY)} tools`, async () => {
    const upstreamId = await seedUpstream(0);
    await sync(upstreamId, listing(Array.from({ length: MANY }, (_, n) => `tool_${String(n)}`)));
    const archive = new ArchiveUpstreamUseCase({
      transaction: new PrismaUpstreamsTransaction(app, { newId: () => ids.newId() }),
      clock,
    });

    await archive.execute({ workspaceId, userId, ip: null, upstreamId });

    const tools = await toolsOf(upstreamId);
    expect(tools).toHaveLength(MANY);
    expect(tools.filter((tool) => tool.archivedAt === null)).toEqual([]);
  }, 60_000);
});
