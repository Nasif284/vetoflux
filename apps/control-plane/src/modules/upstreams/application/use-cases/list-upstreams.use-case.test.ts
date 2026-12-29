import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryUpstreamsStore } from "../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { InMemoryUpstreamsTransaction } from "../../../../../test/fakes/upstreams/services/in-memory-upstreams-transaction.ts";
import { RecordingCredentialSealer } from "../../../../../test/fakes/upstreams/services/recording-credential-sealer.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AuthTypes } from "../../domain/enums/auth-type.enum.ts";
import { UpstreamKinds } from "../../domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "../../domain/enums/upstream-transport.enum.ts";
import type { IAddUpstreamInput } from "../ports/use-cases/add-upstream.use-case.port.ts";
import { AddUpstreamUseCase } from "./add-upstream.use-case.ts";

import { ListUpstreamsUseCase } from "./list-upstreams.use-case.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const SECRET = "sk-live-super-secret-1234";
const BASE_URL = "https://mcp.example.com/v1";

function setup() {
  const store = new InMemoryUpstreamsStore();
  const transaction = new InMemoryUpstreamsTransaction(store);
  const sealer = new RecordingCredentialSealer();
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const addUpstream = new AddUpstreamUseCase({ transaction, sealer, ids, clock });
  const listUpstreams = new ListUpstreamsUseCase({ transaction });

  async function seed(name: string, overrides: Partial<IAddUpstreamInput> = {}): Promise<string> {
    clock.advanceSeconds(1);
    const result = await addUpstream.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: null,
      name,
      kind: UpstreamKinds.MCP_REMOTE,
      baseUrl: BASE_URL,
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      credential: { secret: SECRET },
      ...overrides,
    });
    return result.id;
  }

  return { store, transaction, listUpstreams, seed };
}

async function failureOf(work: Promise<unknown>): Promise<DomainError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof DomainError) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected the call to be rejected");
}

describe("ListUpstreams: invalid paging is refused before any I/O", () => {
  it("refuses page 0 and opens no transaction", async () => {
    const { listUpstreams, transaction } = setup();

    const error = await failureOf(
      listUpstreams.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, page: 0 }),
    );

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toStrictEqual([{ field: "page", rule: ErrorRules.RANGE }]);
    expect(transaction.workspacesSeen).toStrictEqual([]);
  });

  it("refuses limit 101 and opens no transaction", async () => {
    const { listUpstreams, transaction } = setup();

    const error = await failureOf(
      listUpstreams.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, limit: 101 }),
    );

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toStrictEqual([{ field: "limit", rule: ErrorRules.RANGE }]);
    expect(transaction.workspacesSeen).toStrictEqual([]);
  });
});

describe("ListUpstreams: what is listed", () => {
  it("runs one transaction scoped to the workspace and the acting user", async () => {
    const { listUpstreams, transaction, seed } = setup();
    await seed("first");
    transaction.workspacesSeen.length = 0;

    await listUpstreams.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
  });

  it("excludes archived upstreams", async () => {
    const { listUpstreams, store, seed } = setup();
    const keptId = await seed("kept");
    const archivedId = await seed("gone");
    const archived = store.upstreams.get(archivedId);
    archived?.archive(T0, 0, USER_ID);

    const result = await listUpstreams.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });

    expect(result.items.map((item) => item.id)).toStrictEqual([keptId]);
    expect(result.totalItems).toBe(1);
  });

  it("lists only the callers workspace", async () => {
    const { listUpstreams, seed } = setup();
    const mineId = await seed("mine");

    const result = await listUpstreams.execute({
      workspaceId: OTHER_WORKSPACE_ID,
      userId: USER_ID,
    });
    const mine = await listUpstreams.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });

    expect(result.items).toStrictEqual([]);
    expect(result.totalItems).toBe(0);
    expect(mine.items.map((item) => item.id)).toStrictEqual([mineId]);
  });

  it("filters by kind", async () => {
    const { listUpstreams, seed } = setup();
    await seed("remote-one");
    const localId = await seed("local-one", {
      kind: UpstreamKinds.MCP_LOCAL,
      baseUrl: undefined,
      transport: UpstreamTransports.STDIO,
      authType: AuthTypes.NONE,
      credential: undefined,
    });

    const result = await listUpstreams.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      kind: UpstreamKinds.MCP_LOCAL,
    });

    expect(result.items.map((item) => item.id)).toStrictEqual([localId]);
  });

  it("lists the oldest first with the current credential version and hint", async () => {
    const { listUpstreams, seed } = setup();
    const firstId = await seed("first");
    const secondId = await seed("second", {
      authType: AuthTypes.BASIC,
      credential: { username: "svc-account", password: "p4ssw0rd-very-private-9876" },
    });
    const thirdId = await seed("third", {
      kind: UpstreamKinds.MCP_LOCAL,
      baseUrl: undefined,
      transport: UpstreamTransports.STDIO,
      authType: AuthTypes.NONE,
      credential: undefined,
    });

    const result = await listUpstreams.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });

    expect(result.items.map((item) => item.id)).toStrictEqual([firstId, secondId, thirdId]);
    expect(result.items[0]?.credentialVersion).toBe(1);
    expect(result.items[0]?.credentialHint).toBe(SECRET.slice(-4));
    expect(result.items[1]?.credentialHint).toBe("9876");
    expect(result.items[2]?.credentialVersion).toBeNull();
    expect(result.items[2]?.credentialHint).toBeNull();
  });

  it("answers the page info", async () => {
    const { listUpstreams, seed } = setup();
    await seed("one");
    await seed("two");
    const threeId = await seed("three");

    const result = await listUpstreams.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      page: 2,
      limit: 2,
    });

    expect(result.items.map((item) => item.id)).toStrictEqual([threeId]);
    expect(result.page).toBe(2);
    expect(result.limit).toBe(2);
    expect(result.totalItems).toBe(3);
    expect(result.totalPages).toBe(2);
  });

  it("never puts the secret or sealed bytes in the result", async () => {
    const { listUpstreams, seed } = setup();
    await seed("first");

    const result = await listUpstreams.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID });

    const text = JSON.stringify(result);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("ciphertext");
    expect(text).not.toContain("wrappedDek");
  });
});
