import { DomainError, ErrorCodes } from "@vetoflux/errors";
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
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import { AddUpstreamUseCase } from "./add-upstream.use-case.ts";
import { GetUpstreamUseCase } from "./get-upstream.use-case.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const SECRET = "sk-live-super-secret-1234";
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";

function setup() {
  const store = new InMemoryUpstreamsStore();
  const transaction = new InMemoryUpstreamsTransaction(store);
  const sealer = new RecordingCredentialSealer();
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const addUpstream = new AddUpstreamUseCase({ transaction, sealer, ids, clock });
  const getUpstream = new GetUpstreamUseCase({ transaction });

  async function seed(): Promise<string> {
    const result = await addUpstream.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: null,
      name: "github-mcp",
      kind: UpstreamKinds.MCP_REMOTE,
      baseUrl: "https://mcp.example.com/v1",
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      credential: { secret: SECRET },
    });
    return result.id;
  }

  function grant(upstreamId: string, agentId: string, agentName: string, agentArchived: boolean) {
    store.grants.push({
      workspaceId: WORKSPACE_ID.value,
      upstreamId,
      agentId,
      agentName,
      agentArchived,
    });
  }

  return { store, transaction, getUpstream, seed, grant };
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

describe("GetUpstream: not found", () => {
  it("answers upstreamNotFound for a malformed id", async () => {
    const { getUpstream } = setup();

    const error = await failureOf(
      getUpstream.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, upstreamId: "nope" }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });

  it("answers upstreamNotFound for an unknown id", async () => {
    const { getUpstream } = setup();

    const error = await failureOf(
      getUpstream.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, upstreamId: UNKNOWN_ID }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });

  it("answers the same upstreamNotFound for another workspace's upstream", async () => {
    const { getUpstream, seed } = setup();
    const id = await seed();

    const error = await failureOf(
      getUpstream.execute({ workspaceId: OTHER_WORKSPACE_ID, userId: USER_ID, upstreamId: id }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });

  it("answers upstreamNotFound for an archived upstream", async () => {
    const { getUpstream, store, seed } = setup();
    const id = await seed();
    store.upstreams.get(id)?.archive(T0, 0, USER_ID);

    const error = await failureOf(
      getUpstream.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, upstreamId: id }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });
});

describe("GetUpstream: success", () => {
  it("reads in one transaction scoped to the workspace and the acting user", async () => {
    const { getUpstream, transaction, seed } = setup();
    const id = await seed();
    transaction.workspacesSeen.length = 0;

    await getUpstream.execute({ workspaceId: WORKSPACE_ID, userId: USER_ID, upstreamId: id });

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
  });

  it("returns the summary with the current credential version and hint", async () => {
    const { getUpstream, seed } = setup();
    const id = await seed();

    const result = await getUpstream.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      upstreamId: id,
    });

    expect(result.id).toBe(id);
    expect(result.name).toBe("github-mcp");
    expect(result.credentialVersion).toBe(1);
    expect(result.credentialHint).toBe(SECRET.slice(-4));
    expect(result.version).toBe(1);
  });

  it("lists the granted agents that are not archived", async () => {
    const { getUpstream, seed, grant } = setup();
    const id = await seed();
    grant(id, "agent-1", "alpha", false);
    grant(id, "agent-2", "beta", true);
    grant(UNKNOWN_ID, "agent-3", "gamma", false);

    const result = await getUpstream.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      upstreamId: id,
    });

    expect(result.grantedAgents).toStrictEqual([{ agentId: "agent-1", agentName: "alpha" }]);
  });

  it("returns version and hint only, never sealed bytes or the secret", async () => {
    const { getUpstream, seed } = setup();
    const id = await seed();

    const result = await getUpstream.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      upstreamId: id,
    });

    const text = JSON.stringify(result);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("ciphertext");
    expect(text).not.toContain("nonce");
    expect(text).not.toContain("wrappedDek");
  });
});
