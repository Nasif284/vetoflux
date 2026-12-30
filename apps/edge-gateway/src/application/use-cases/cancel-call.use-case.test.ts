import { ErrorCodes } from "@vetoflux/errors";
import { beforeEach, describe, expect, it } from "vitest";
import {
  anAccess,
  OTHER_AGENT_ID,
  WORKSPACE_ID,
} from "../../../test/builders/workspace-config.builder.ts";
import { EventLog } from "../../../test/fakes/services/event-log.ts";
import { FakeCredentialOpener } from "../../../test/fakes/services/fake-credential-opener.ts";
import { FAKE_ID_KEY, FakeSessionToken } from "../../../test/fakes/services/fake-session-token.ts";
import { FakeUpstreamMcp } from "../../../test/fakes/services/fake-upstream-mcp.ts";
import { FakeUpstreamSlots } from "../../../test/fakes/services/fake-upstream-slots.ts";
import { ProtocolVersions } from "../../domain/enums/protocol-version.enum.ts";
import { UpstreamStatuses } from "../../domain/enums/upstream-status.enum.ts";
import { UpstreamTransports } from "../../domain/enums/upstream-transport.enum.ts";
import type { ICancelCallInput } from "../ports/use-cases/cancel-call.use-case.port.ts";
import { CancelCallUseCase } from "./cancel-call.use-case.ts";

const SESSION = { upstreamSessionId: "u-1", protocolVersion: ProtocolVersions.V2025_06_18 };

let sessionToken: FakeSessionToken;
let credentialOpener: FakeCredentialOpener;
let slots: FakeUpstreamSlots;
let upstreamMcp: FakeUpstreamMcp;
let token: string;

beforeEach(() => {
  const log = new EventLog();
  sessionToken = new FakeSessionToken();
  credentialOpener = new FakeCredentialOpener(log);
  slots = new FakeUpstreamSlots();
  upstreamMcp = new FakeUpstreamMcp(log);
  const { agent, upstream } = anAccess();
  token = sessionToken.seal(SESSION, {
    workspaceId: WORKSPACE_ID,
    agentId: agent.id,
    upstreamId: upstream.id,
    baseUrl: "https://mcp.example.test/mcp",
  });
});

function cancel(overrides: Partial<ICancelCallInput> = {}) {
  return new CancelCallUseCase({ sessionToken, credentialOpener, slots, upstreamMcp }).execute({
    access: anAccess(),
    sessionToken: token,
    requestId: 41,
    signal: new AbortController().signal,
    ...overrides,
  });
}

function expectNothingContacted(): void {
  expect(credentialOpener.opened).toEqual([]);
  expect(upstreamMcp.targets).toEqual([]);
  expect(slots.held).toBe(0);
}

describe("CancelCallUseCase", () => {
  it("contacts nothing over SSE, where no upstream session outlives its request", async () => {
    await cancel({ access: anAccess({ upstream: { transport: UpstreamTransports.SSE } }) });

    expectNothingContacted();
  });

  it("checks the session token over SSE too", async () => {
    const access = anAccess({ upstream: { transport: UpstreamTransports.SSE } });

    await expect(cancel({ access, sessionToken: "made-up" })).rejects.toMatchObject({
      code: ErrorCodes.NOT_FOUND,
    });
  });

  it("refuses a request without a session token", async () => {
    await expect(cancel({ sessionToken: null })).rejects.toMatchObject({
      code: ErrorCodes.VALIDATION_FAILED,
    });
    expectNothingContacted();
  });

  it("does not cancel in another agent's session", async () => {
    const foreign = sessionToken.seal(SESSION, {
      workspaceId: WORKSPACE_ID,
      agentId: OTHER_AGENT_ID,
      upstreamId: anAccess().upstream.id,
      baseUrl: "https://mcp.example.test/mcp",
    });

    await expect(cancel({ sessionToken: foreign })).rejects.toMatchObject({
      code: ErrorCodes.NOT_FOUND,
    });
    expectNothingContacted();
  });

  it("checks the session before the upstream's state", async () => {
    const access = anAccess({ upstream: { status: UpstreamStatuses.DISABLED } });

    await expect(cancel({ access, sessionToken: "made-up" })).rejects.toMatchObject({
      code: ErrorCodes.NOT_FOUND,
    });
  });

  it("answers unreachable for a disabled upstream before taking a slot or the credential", async () => {
    const access = anAccess({ upstream: { status: UpstreamStatuses.DISABLED } });

    await expect(cancel({ access })).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_UNREACHABLE,
    });
    expect(slots.acquiredFor).toEqual([]);
    expectNothingContacted();
  });

  it("answers unavailable when no upstream slot is left", async () => {
    slots.empty = true;

    await expect(cancel()).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    expectNothingContacted();
  });

  it("sends nothing upstream when the credential cannot be opened", async () => {
    credentialOpener.failing = true;

    await expect(cancel()).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    expect(upstreamMcp.cancelled).toEqual([]);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.held).toBe(0);
  });

  it("gives back the slot and closes the connection when the upstream fails", async () => {
    const failure = new Error("upstream down");
    upstreamMcp.failures.cancel = failure;

    await expect(cancel()).rejects.toBe(failure);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.held).toBe(0);
  });

  it("contacts nothing when the signal is already aborted", async () => {
    await expect(cancel({ signal: AbortSignal.abort() })).rejects.toThrow();
    expect(upstreamMcp.targets).toEqual([]);
    expect(slots.held).toBe(0);
  });

  it("passes the cancellation to the same upstream session", async () => {
    const controller = new AbortController();

    await cancel({ signal: controller.signal });

    expect(upstreamMcp.cancelled).toEqual([
      { session: { ...SESSION, idKey: FAKE_ID_KEY }, requestId: 41 },
    ]);
    expect(upstreamMcp.initialized).toEqual([]);
    expect(upstreamMcp.targets[0]?.credential).toBe(credentialOpener.returned[0]);
    controller.abort();
    expect(upstreamMcp.targets[0]?.signal.aborted).toBe(true);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.released).toBe(1);
  });
});
