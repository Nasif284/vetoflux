import { ErrorCodes } from "@vetoflux/errors";
import { beforeEach, describe, expect, it } from "vitest";
import { anAccess, WORKSPACE_ID } from "../../../test/builders/workspace-config.builder.ts";
import { EventLog } from "../../../test/fakes/services/event-log.ts";
import { FakeAnswerBytes } from "../../../test/fakes/services/fake-answer-bytes.ts";
import { FakeCredentialOpener } from "../../../test/fakes/services/fake-credential-opener.ts";
import { FakeSessionToken } from "../../../test/fakes/services/fake-session-token.ts";
import { FakeUpstreamMcp } from "../../../test/fakes/services/fake-upstream-mcp.ts";
import { FakeUpstreamSlots } from "../../../test/fakes/services/fake-upstream-slots.ts";
import { ProtocolVersions } from "../../domain/enums/protocol-version.enum.ts";
import { UpstreamStatuses } from "../../domain/enums/upstream-status.enum.ts";
import type { IOpenMcpSessionInput } from "../ports/use-cases/open-mcp-session.use-case.port.ts";
import { OpenMcpSessionUseCase } from "./open-mcp-session.use-case.ts";

let sessionToken: FakeSessionToken;
let credentialOpener: FakeCredentialOpener;
let slots: FakeUpstreamSlots;
let upstreamMcp: FakeUpstreamMcp;

beforeEach(() => {
  const log = new EventLog();
  sessionToken = new FakeSessionToken();
  credentialOpener = new FakeCredentialOpener(log);
  slots = new FakeUpstreamSlots();
  upstreamMcp = new FakeUpstreamMcp(log);
});

function open(overrides: Partial<IOpenMcpSessionInput> = {}) {
  return new OpenMcpSessionUseCase({
    sessionToken,
    credentialOpener,
    slots,
    answerBytes: new FakeAnswerBytes(),
    upstreamMcp,
  }).execute({
    access: anAccess(),
    protocolVersion: "2025-06-18",
    signal: new AbortController().signal,
    ...overrides,
  });
}

describe("OpenMcpSessionUseCase", () => {
  it("answers unreachable for a disabled upstream before taking a slot or the credential", async () => {
    const access = anAccess({ upstream: { status: UpstreamStatuses.DISABLED } });

    await expect(open({ access })).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_UNREACHABLE,
    });
    expect(slots.acquiredFor).toEqual([]);
    expect(credentialOpener.opened).toEqual([]);
    expect(upstreamMcp.targets).toEqual([]);
  });

  it("answers unavailable when no upstream slot is left", async () => {
    slots.empty = true;

    await expect(open()).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    expect(credentialOpener.opened).toEqual([]);
    expect(upstreamMcp.targets).toEqual([]);
  });

  it("sends nothing upstream when the credential cannot be opened", async () => {
    credentialOpener.failing = true;

    await expect(open()).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    expect(upstreamMcp.initialized).toEqual([]);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.held).toBe(0);
  });

  it("gives back the slot and closes the connection when initialize fails", async () => {
    const failure = new Error("upstream down");
    upstreamMcp.failures.initialize = failure;

    await expect(open()).rejects.toBe(failure);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.held).toBe(0);
  });

  it("contacts nothing when the signal is already aborted", async () => {
    await expect(open({ signal: AbortSignal.abort() })).rejects.toThrow();
    expect(upstreamMcp.targets).toEqual([]);
    expect(slots.held).toBe(0);
  });

  it.each([
    ["2025-06-18", "2025-06-18"],
    ["2025-03-26", "2025-03-26"],
    ["2024-11-05", "2025-06-18"],
    ["not a version", "2025-06-18"],
  ])("asked for %s, offers %s to the upstream", async (asked, offered) => {
    await open({ protocolVersion: asked });

    expect(upstreamMcp.initialized).toEqual([offered]);
  });

  it("answers the version of the session the upstream returned", async () => {
    upstreamMcp.sessionToReturn = {
      upstreamSessionId: null,
      protocolVersion: ProtocolVersions.V2025_03_26,
    };

    const opened = await open({ protocolVersion: "2025-06-18" });

    expect(opened.protocolVersion).toBe("2025-03-26");
  });

  it("seals the upstream's session for this agent, upstream and base URL", async () => {
    const access = anAccess();

    const opened = await open({ access });

    const owner = {
      workspaceId: WORKSPACE_ID,
      agentId: access.agent.id,
      upstreamId: access.upstream.id,
      baseUrl: "https://mcp.example.test/mcp",
    };
    expect(sessionToken.open(opened.sessionToken, owner)).toMatchObject(
      upstreamMcp.sessionToReturn,
    );
  });

  it("connects with the opened credential and the request's signal, then releases both", async () => {
    const access = anAccess();
    const controller = new AbortController();

    await open({ access, signal: controller.signal });

    const [target] = upstreamMcp.targets;
    expect(target?.upstream).toBe(access.upstream);
    expect(target?.credential).toBe(credentialOpener.returned[0]);
    controller.abort();
    expect(target?.signal.aborted).toBe(true);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.acquiredFor).toEqual([{ workspaceId: WORKSPACE_ID, agentId: access.agent.id }]);
    expect(slots.released).toBe(1);
  });
});
