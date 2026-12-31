import { timingSafeEqual } from "node:crypto";
import { inspect } from "node:util";
import { ErrorCodes } from "@vetoflux/errors";
import { beforeEach, describe, expect, it } from "vitest";
import {
  aPolicyBundle,
  aTool,
  aToolLabels,
  anAccess,
  fakeHash,
  UPSTREAM_ID,
  WORKSPACE_ID,
} from "../../../test/builders/workspace-config.builder.ts";
import { EventLog } from "../../../test/fakes/services/event-log.ts";
import { FakeAnswerBytes } from "../../../test/fakes/services/fake-answer-bytes.ts";
import { FakeCredentialOpener } from "../../../test/fakes/services/fake-credential-opener.ts";
import { FAKE_ID_KEY, FakeSessionToken } from "../../../test/fakes/services/fake-session-token.ts";
import {
  aRawTool,
  FakeToolFingerprinter,
} from "../../../test/fakes/services/fake-tool-fingerprinter.ts";
import { FakeUpstreamMcp } from "../../../test/fakes/services/fake-upstream-mcp.ts";
import { FakeUpstreamSlots } from "../../../test/fakes/services/fake-upstream-slots.ts";
import { FixedClock } from "../../../test/fakes/services/fixed-clock.ts";
import { InMemoryCheckedTools } from "../../../test/fakes/services/in-memory-checked-tools.ts";
import { RecordingToolChangeReporter } from "../../../test/fakes/services/recording-tool-change-reporter.ts";
import { ScriptedVerdictClient } from "../../../test/fakes/services/scripted-verdict-client.ts";
import type { IApprovedHashes } from "../../domain/entities/upstream.entity.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { ProtocolVersions } from "../../domain/enums/protocol-version.enum.ts";
import { ToolScopes } from "../../domain/enums/tool-scope.enum.ts";
import { ToolStatuses } from "../../domain/enums/tool-status.enum.ts";
import { UpstreamStatuses } from "../../domain/enums/upstream-status.enum.ts";
import { Verdicts } from "../../domain/enums/verdict.enum.ts";
import { ToolRules } from "../../domain/services/tool-rules.ts";
import type { ICallListener } from "../ports/services/upstream-mcp.port.ts";
import type { ICallToolInput } from "../ports/use-cases/call-tool.use-case.port.ts";
import { CallToolUseCase } from "./call-tool.use-case.ts";

const START = new Date("2026-12-30T12:00:00.000Z");
const BASE_URL = "https://mcp.example.test/mcp";
const SESSION = { upstreamSessionId: "u-1", protocolVersion: ProtocolVersions.V2025_06_18 };
const APPROVED = { descriptionHash: fakeHash(2), schemaHash: fakeHash(3) };
const CHANGED = { descriptionHash: fakeHash(9), schemaHash: fakeHash(3) };
const VERDICT_TIMEOUT_MS = 20;
const REQUEST_ID = "99999999-9999-4999-8999-999999999999";
const CALL = {
  requestId: "req-1",
  name: "search_issues",
  arguments: { query: "bug" },
  progressToken: 5,
};
const CHECK_KEY = {
  workspaceId: WORKSPACE_ID,
  upstreamId: UPSTREAM_ID,
  baseUrl: BASE_URL,
  toolName: "search_issues",
};
const OTHER_TOOL_ID = "66666666-6666-4666-8666-777777777777";
const TOOL_LABELS = [
  "readsPrivate",
  "readsUntrusted",
  "sendsExternal",
  "writesData",
  "canReceivePii",
] as const;
const LISTENER: ICallListener = {
  streamStarted: () => undefined,
  progressed: () => undefined,
};

let log: EventLog;
let sessionToken: FakeSessionToken;
let credentialOpener: FakeCredentialOpener;
let slots: FakeUpstreamSlots;
let upstreamMcp: FakeUpstreamMcp;
let checkedTools: InMemoryCheckedTools;
let changeReporter: RecordingToolChangeReporter;
let verdictClient: ScriptedVerdictClient;
let clock: FixedClock;
let token: string;

beforeEach(() => {
  log = new EventLog();
  sessionToken = new FakeSessionToken();
  credentialOpener = new FakeCredentialOpener(log);
  slots = new FakeUpstreamSlots();
  upstreamMcp = new FakeUpstreamMcp(log);
  checkedTools = new InMemoryCheckedTools();
  changeReporter = new RecordingToolChangeReporter();
  verdictClient = new ScriptedVerdictClient(log);
  clock = new FixedClock(START);
  token = sessionToken.seal(SESSION, {
    workspaceId: WORKSPACE_ID,
    agentId: anAccess().agent.id,
    upstreamId: UPSTREAM_ID,
    baseUrl: BASE_URL,
  });
});

function call(overrides: Partial<ICallToolInput> = {}) {
  const access = overrides.access ?? anAccess();
  return new CallToolUseCase({
    sessionToken,
    credentialOpener,
    slots,
    answerBytes: new FakeAnswerBytes(),
    upstreamMcp,
    fingerprinter: new FakeToolFingerprinter(),
    checkedTools,
    changeReporter,
    rules: new ToolRules({ sameBytes: (a, b) => timingSafeEqual(a, b) }),
    clock,
    verdictClient,
    verdictTimeoutMs: VERDICT_TIMEOUT_MS,
  }).execute({
    requestId: REQUEST_ID,
    access,
    recheckAccess: () => Promise.resolve(access),
    sessionToken: token,
    call: CALL,
    sessionLabel: "run-1",
    listener: LISTENER,
    signal: new AbortController().signal,
    ...overrides,
  });
}

function checkedAgo(ms: number, hashes: IApprovedHashes | null = APPROVED): void {
  checkedTools.save(CHECK_KEY, { hashes, checkedAt: new Date(START.getTime() - ms) });
}

function upstreamLists(...tools: unknown[]): void {
  upstreamMcp.pageFor = () => ({ tools, nextCursor: null });
}

/** Page `n` has the cursor `n`; only the page `toolPage` lists the tool. */
function upstreamPages(toolPage: number): void {
  upstreamMcp.pageFor = (cursor) => {
    const page = cursor === null ? 1 : Number(cursor);
    return { tools: page === toolPage ? [aRawTool()] : [], nextCursor: String(page + 1) };
  };
}

function expectNothingContacted(): void {
  expect(credentialOpener.opened).toEqual([]);
  expect(upstreamMcp.targets).toEqual([]);
  expect(verdictClient.requests).toEqual([]);
  expect(slots.held).toBe(0);
}

function expectNothingForwarded(): void {
  expect(upstreamMcp.called).toEqual([]);
  expect(upstreamMcp.open).toBe(0);
  expect(slots.held).toBe(0);
}

describe("CallToolUseCase checks before any contact", () => {
  beforeEach(() => {
    checkedAgo(0);
  });

  it("refuses a call without a session token", async () => {
    await expect(call({ sessionToken: null })).rejects.toMatchObject({
      code: ErrorCodes.VALIDATION_FAILED,
    });
    expectNothingContacted();
  });

  it("answers not found for a session token that does not open", async () => {
    sessionToken.refusesAll = true;

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.NOT_FOUND });
    expectNothingContacted();
  });

  it("checks the session before the tool", async () => {
    const access = anAccess({ upstream: { tools: [] } });

    await expect(call({ access, sessionToken: "made-up" })).rejects.toMatchObject({
      code: ErrorCodes.NOT_FOUND,
    });
  });

  it.each([
    ["exists", [aTool()]],
    ["does not exist", []],
  ])("refuses a tool outside a listed grant when it %s", async (_case, tools) => {
    const access = anAccess({
      upstream: { tools },
      grant: { toolScope: ToolScopes.LISTED, allowedToolNames: ["other_tool"] },
    });

    await expect(call({ access })).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_NOT_GRANTED,
    });
    expectNothingContacted();
  });

  it.each([
    ["held", [aTool({ status: ToolStatuses.HELD })]],
    ["not in the config", []],
    ["not approved", [aTool({ approved: null })]],
  ])("answers held for a tool that is %s", async (_case, tools) => {
    await expect(call({ access: anAccess({ upstream: { tools } }) })).rejects.toMatchObject({
      code: ErrorCodes.TOOL_HELD,
    });
    expectNothingContacted();
  });

  it("answers disabled for a disabled tool", async () => {
    const tools = [aTool({ status: ToolStatuses.DISABLED })];

    await expect(call({ access: anAccess({ upstream: { tools } }) })).rejects.toMatchObject({
      code: ErrorCodes.TOOL_DISABLED,
    });
    expectNothingContacted();
  });

  it("answers unreachable for a disabled upstream before taking a slot or the credential", async () => {
    const access = anAccess({ upstream: { status: UpstreamStatuses.DISABLED } });

    await expect(call({ access })).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_UNREACHABLE,
    });
    expect(slots.acquiredFor).toEqual([]);
    expectNothingContacted();
  });

  it("answers unavailable when no upstream slot is left", async () => {
    slots.empty = true;

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    expect(credentialOpener.opened).toEqual([]);
    expect(upstreamMcp.targets).toEqual([]);
  });

  it.each([
    ["changed hashes", CHANGED],
    ["no hashes", null],
  ])("answers held, without contact, when a fresh check saw %s", async (_case, hashes) => {
    checkedAgo(60_000, hashes);

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.TOOL_HELD });
    expectNothingContacted();
  });

  it("answers held for a changed tool even without a published policy", async () => {
    checkedAgo(0, CHANGED);
    const access = anAccess({ policyVersionId: null });

    await expect(call({ access })).rejects.toMatchObject({ code: ErrorCodes.TOOL_HELD });
    expectNothingContacted();
  });

  it.each([null, ""])(
    "blocks when the workspace has no published policy (%j)",
    async (policyVersionId) => {
      await expect(call({ access: anAccess({ policyVersionId }) })).rejects.toMatchObject({
        code: ErrorCodes.POLICY_BLOCKED,
      });
      expectNothingContacted();
    },
  );

  it("blocks without a published policy before listing an unchecked tool", async () => {
    checkedAgo(120_000);

    await expect(call({ access: anAccess({ policyVersionId: null }) })).rejects.toMatchObject({
      code: ErrorCodes.POLICY_BLOCKED,
    });
    expectNothingContacted();
  });

  it("blocks a call with a policy version but no policy bytes", async () => {
    await expect(call({ access: anAccess({ policyBundle: null }) })).rejects.toMatchObject({
      code: ErrorCodes.POLICY_BLOCKED,
    });
    expectNothingContacted();
  });

  it("blocks without policy bytes before listing an unchecked tool", async () => {
    checkedAgo(120_000);

    await expect(call({ access: anAccess({ policyBundle: null }) })).rejects.toMatchObject({
      code: ErrorCodes.POLICY_BLOCKED,
    });
    expectNothingContacted();
  });

  it("contacts nothing when the signal is already aborted", async () => {
    await expect(call({ signal: AbortSignal.abort() })).rejects.toThrow();
    expect(upstreamMcp.targets).toEqual([]);
    expect(slots.held).toBe(0);
  });
});

describe("CallToolUseCase verdict gate", () => {
  beforeEach(() => {
    checkedAgo(0);
  });

  async function expectClosedWith(code: string): Promise<void> {
    await expect(call()).rejects.toMatchObject({ code });
    expectNothingForwarded();
    expect(credentialOpener.opened).toEqual([]);
  }

  it("blocks when the verdict is block", async () => {
    verdictClient.answers(Verdicts.BLOCK);

    await expectClosedWith(ErrorCodes.POLICY_BLOCKED);
  });

  it("blocks when the verdict client rejects", async () => {
    verdictClient.rejects(new Error("engine down"));

    await expectClosedWith(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it("blocks when the verdict client throws at once", async () => {
    verdictClient.throwsAtOnce(new Error("engine down"));

    await expectClosedWith(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it.each([["ALLOW"], ["allow "], [""], [true], [1], [null], [undefined], [{ verdict: "allow" }]])(
    "blocks when the verdict is the unknown value %j",
    async (value) => {
      verdictClient.answers(value);

      await expectClosedWith(ErrorCodes.GATEWAY_UNAVAILABLE);
    },
  );

  it("blocks when the verdict client does not answer in time", async () => {
    verdictClient.neverAnswers();

    await expectClosedWith(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it("never forwards on an allow that arrives after the timeout", async () => {
    verdictClient.neverAnswers();
    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });

    verdictClient.answerLate(Verdicts.ALLOW);
    await new Promise((resolve) => setImmediate(resolve));

    expectNothingForwarded();
    expect(credentialOpener.opened).toEqual([]);
  });

  it("forwards nothing when the agent goes away during the verdict", async () => {
    const controller = new AbortController();
    verdictClient.onEvaluate = () => {
      controller.abort();
    };

    await expect(call({ signal: controller.signal })).rejects.toThrow();

    expect(verdictClient.requests).toHaveLength(1);
    expectNothingForwarded();
  });

  it("asks the verdict with everything the policy engine judges", async () => {
    const labels = aToolLabels({ readsPrivate: true, sendsExternal: true, canReceivePii: true });
    const access = anAccess({
      policyVersionId: "policy-9",
      agent: { name: "billing-bot", environment: "staging" },
      upstream: { tools: [aTool({ labels })] },
    });

    await call({ access });

    expect(verdictClient.requests).toEqual([
      {
        requestId: REQUEST_ID,
        workspaceId: WORKSPACE_ID,
        agentId: access.agent.id,
        agentName: "billing-bot",
        agentEnvironment: "staging",
        upstreamId: UPSTREAM_ID,
        upstreamName: "github",
        toolId: aTool().id,
        toolName: "search_issues",
        toolLabels: labels,
        arguments: { query: "bug" },
        policyVersionId: "policy-9",
        policyBundle: aPolicyBundle(),
        sessionLabel: "run-1",
        sessionFlags: { readPrivate: null, readUntrusted: null },
      },
    ]);
  });

  it("does not open the credential before the verdict is allow", async () => {
    await call();

    expect(log.events.indexOf("verdict")).toBeGreaterThanOrEqual(0);
    expect(log.events.indexOf("credential.open")).toBeGreaterThan(log.events.indexOf("verdict"));
  });

  it("forwards once when the verdict is allow", async () => {
    const controller = new AbortController();

    const answer = await call({ signal: controller.signal });

    expect(answer).toBe(upstreamMcp.answer);
    expect(upstreamMcp.called).toHaveLength(1);
    expect(upstreamMcp.called[0]?.session).toEqual({ ...SESSION, idKey: FAKE_ID_KEY });
    expect(upstreamMcp.called[0]?.call).toEqual(CALL);
    expect(upstreamMcp.called[0]?.listener).toBe(LISTENER);
    expect(upstreamMcp.targets.at(-1)?.credential).toBe(credentialOpener.returned[0]);
    expect(upstreamMcp.listed).toEqual([]);
    expect(upstreamMcp.initialized).toEqual([]);
    controller.abort();
    expect(upstreamMcp.targets.at(-1)?.signal.aborted).toBe(true);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.held).toBe(0);
  });

  it("returns an upstream error answer as it is", async () => {
    upstreamMcp.answer = { kind: "error", code: -32602, message: "bad params" };

    await expect(call()).resolves.toBe(upstreamMcp.answer);
  });

  it("never retries a call that fails", async () => {
    const failure = new Error("connection cut");
    upstreamMcp.failures.callTool = failure;

    await expect(call()).rejects.toBe(failure);
    expect(upstreamMcp.called).toHaveLength(1);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.held).toBe(0);
  });

  it("forwards nothing when the credential cannot be opened after an allow", async () => {
    credentialOpener.failing = true;

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    expectNothingForwarded();
  });
});

describe("CallToolUseCase live definition check", () => {
  it.each([
    ["there is no check", null],
    ["the check is over 60 seconds old", 60_001],
    ["the check is from the future", -1],
  ])("lists the tools before the verdict when %s", async (_case, age) => {
    if (age !== null) {
      checkedAgo(age);
    }

    await call();

    expect(upstreamMcp.listed).toEqual([
      { session: { ...SESSION, idKey: FAKE_ID_KEY }, cursor: null },
    ]);
    expect(log.events.indexOf("credential.open")).toBeLessThan(
      log.events.indexOf("upstream.listTools"),
    );
    expect(log.events.indexOf("upstream.listTools")).toBeLessThan(log.events.indexOf("verdict"));
    expect(upstreamMcp.called).toHaveLength(1);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.held).toBe(0);
    expect(checkedTools.find(CHECK_KEY)).toEqual({ hashes: APPROVED, checkedAt: START });
  });

  it("does not list again while the check is exactly 60 seconds old", async () => {
    checkedAgo(60_000);

    await call();

    expect(upstreamMcp.listed).toEqual([]);
    expect(upstreamMcp.called).toHaveLength(1);
  });

  it("lists again when an old check saw a change that is gone now", async () => {
    checkedAgo(60_001, CHANGED);

    await call();

    expect(upstreamMcp.listed).toHaveLength(1);
    expect(upstreamMcp.called).toHaveLength(1);
  });

  it.each([
    ["changed", [aRawTool({ descriptionFill: 9 })]],
    ["cannot be hashed", [aRawTool({ unhashable: true })]],
    ["is listed twice", [aRawTool(), aRawTool({ descriptionFill: 9 })]],
  ])("answers held when the live tool %s", async (_case, tools) => {
    upstreamLists(...tools);

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.TOOL_HELD });
    expect(verdictClient.requests).toEqual([]);
    expectNothingForwarded();
    expect(changeReporter.reported).toContainEqual({
      workspaceId: WORKSPACE_ID,
      upstreamId: UPSTREAM_ID,
      toolIds: [aTool().id],
      configVersion: "7",
    });
  });

  it("remembers a changed definition, so the next call contacts nothing", async () => {
    upstreamLists(aRawTool({ descriptionFill: 9 }));
    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.TOOL_HELD });

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.TOOL_HELD });

    expect(checkedTools.find(CHECK_KEY)?.hashes).toEqual(CHANGED);
    expect(upstreamMcp.targets).toHaveLength(1);
    expect(credentialOpener.opened).toHaveLength(1);
  });

  it("answers held, and remembers it, when the upstream no longer lists the tool", async () => {
    upstreamLists();

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.TOOL_HELD });

    expect(checkedTools.find(CHECK_KEY)).toEqual({ hashes: null, checkedAt: START });
    expect(verdictClient.requests).toEqual([]);
    expectNothingForwarded();
  });

  it("follows the cursor until the tool is found, then stops", async () => {
    upstreamPages(3);

    await call();

    expect(upstreamMcp.listed.map(({ cursor }) => cursor)).toEqual([null, "2", "3"]);
    expect(upstreamMcp.called).toHaveLength(1);
  });

  it("finds a tool on the twentieth page", async () => {
    upstreamPages(20);

    await call();

    expect(upstreamMcp.listed).toHaveLength(20);
    expect(upstreamMcp.called).toHaveLength(1);
  });

  it("answers held after 20 pages without the tool", async () => {
    upstreamPages(21);

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.TOOL_HELD });
    expect(upstreamMcp.listed).toHaveLength(20);
    expectNothingForwarded();
  });

  it("answers held when the upstream repeats a cursor", async () => {
    upstreamMcp.pageFor = () => ({ tools: [], nextCursor: "again" });

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.TOOL_HELD });
    expect(upstreamMcp.listed.map(({ cursor }) => cursor)).toEqual([null, "again"]);
    expectNothingForwarded();
  });

  it("asks no verdict when the credential cannot be opened for the check", async () => {
    credentialOpener.failing = true;

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    expect(upstreamMcp.listed).toEqual([]);
    expect(verdictClient.requests).toEqual([]);
    expectNothingForwarded();
  });

  it("asks no verdict when the upstream fails to list", async () => {
    const failure = new Error("upstream down");
    upstreamMcp.failures.listTools = failure;

    await expect(call()).rejects.toBe(failure);
    expect(verdictClient.requests).toEqual([]);
    expectNothingForwarded();
  });

  it("forwards nothing after its own check when the verdict is block", async () => {
    verdictClient.answers(Verdicts.BLOCK);

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.POLICY_BLOCKED });
    expectNothingForwarded();
  });
});

describe("CallToolUseCase access after its own listing", () => {
  beforeEach(() => {
    upstreamLists(aRawTool());
  });

  it("forwards nothing for a key revoked while the tools were listed", async () => {
    const recheckAccess = () => Promise.reject(EdgeGatewayErrors.agentKeyInvalid());

    await expect(call({ recheckAccess })).rejects.toMatchObject({ code: ErrorCodes.KEY_INVALID });
    expect(verdictClient.requests).toEqual([]);
    expectNothingForwarded();
  });

  it("asks for access only after the listing has ended", async () => {
    const heldAtRecheck: number[] = [];
    const recheckAccess = () => {
      heldAtRecheck.push(slots.held);
      return Promise.resolve(anAccess());
    };

    await call({ recheckAccess });

    expect(heldAtRecheck).toEqual([0]);
    expect(upstreamMcp.called).toHaveLength(1);
  });

  it.each([
    [
      "the tool was disabled",
      () => anAccess({ upstream: { tools: [aTool({ status: ToolStatuses.DISABLED })] } }),
      ErrorCodes.TOOL_DISABLED,
    ],
    [
      "the approved definition is another one",
      () => anAccess({ upstream: { tools: [aTool({ approved: CHANGED })] } }),
      ErrorCodes.TOOL_HELD,
    ],
    [
      "the upstream was disabled",
      () => anAccess({ upstream: { status: UpstreamStatuses.DISABLED } }),
      ErrorCodes.UPSTREAM_UNREACHABLE,
    ],
    [
      "the base URL is another one",
      () => anAccess({ upstream: { baseUrl: "https://moved.example.test/mcp" } }),
      ErrorCodes.NOT_FOUND,
    ],
    [
      "the policy was withdrawn",
      () => anAccess({ policyVersionId: null }),
      ErrorCodes.POLICY_BLOCKED,
    ],
    [
      "the policy bytes vanished",
      () => anAccess({ policyBundle: null }),
      ErrorCodes.POLICY_BLOCKED,
    ],
  ])("forwards nothing when %s in the meantime", async (_name, changed, code) => {
    await expect(call({ recheckAccess: () => Promise.resolve(changed()) })).rejects.toMatchObject({
      code,
    });
    expect(verdictClient.requests).toEqual([]);
    expectNothingForwarded();
  });

  it("asks the verdict with the policy version of the newer config", async () => {
    const newer = anAccess({ policyVersionId: "policy-new" });

    await call({ recheckAccess: () => Promise.resolve(newer) });

    expect(verdictClient.requests).toMatchObject([{ policyVersionId: "policy-new" }]);
  });
});

describe("CallToolUseCase access after a handshake", () => {
  beforeEach(() => {
    checkedAgo(0);
    upstreamMcp.needsPreparation = true;
  });

  function expectHandshakeThenNothingForwarded(): void {
    expect(log.events).toContain("upstream.prepareCall");
    expectNothingForwarded();
  }

  it("forwards nothing for a key revoked during the handshake", async () => {
    const recheckAccess = () => Promise.reject(EdgeGatewayErrors.agentKeyInvalid());

    await expect(call({ recheckAccess })).rejects.toMatchObject({ code: ErrorCodes.KEY_INVALID });
    expectHandshakeThenNothingForwarded();
  });

  it.each([
    [
      "the tool was held",
      () => anAccess({ upstream: { tools: [aTool({ status: ToolStatuses.HELD })] } }),
      ErrorCodes.TOOL_HELD,
    ],
    [
      "the tool was disabled",
      () => anAccess({ upstream: { tools: [aTool({ status: ToolStatuses.DISABLED })] } }),
      ErrorCodes.TOOL_DISABLED,
    ],
    [
      "the grant was removed",
      () => anAccess({ grant: { toolScope: ToolScopes.LISTED, allowedToolNames: ["other_tool"] } }),
      ErrorCodes.UPSTREAM_NOT_GRANTED,
    ],
    [
      "the policy bytes were withdrawn",
      () => anAccess({ policyBundle: null }),
      ErrorCodes.POLICY_BLOCKED,
    ],
  ])("forwards nothing when %s during the handshake", async (_name, changed, code) => {
    await expect(call({ recheckAccess: () => Promise.resolve(changed()) })).rejects.toMatchObject({
      code,
    });
    expectHandshakeThenNothingForwarded();
  });

  it.each([
    ["the same config", APPROVED],
    ["a config that approves another definition", CHANGED],
  ])(
    "forwards nothing when the check expires during the handshake, with %s",
    async (_n, approved) => {
      checkedAgo(50_000);
      const recheckAccess = () => {
        clock.advance(14_000);
        return Promise.resolve(anAccess({ upstream: { tools: [aTool({ approved })] } }));
      };

      await expect(call({ recheckAccess })).rejects.toMatchObject({
        code: ErrorCodes.GATEWAY_UNAVAILABLE,
      });
      expectHandshakeThenNothingForwarded();
    },
  );

  it("forwards a call whose check left the shared list during the handshake", async () => {
    const recheckAccess = () => {
      checkedTools.clear();
      return Promise.resolve(anAccess());
    };

    await expect(call({ recheckAccess })).resolves.toEqual(upstreamMcp.answer);
    expect(upstreamMcp.called).toHaveLength(1);
  });

  it("forwards a call that listed the tool itself, although its check left the list", async () => {
    checkedTools.clear();
    const recheckAccess = () => {
      checkedTools.clear();
      return Promise.resolve(anAccess());
    };

    await expect(call({ recheckAccess })).resolves.toEqual(upstreamMcp.answer);
    expect(upstreamMcp.listed).toHaveLength(1);
  });

  it("forwards nothing when its own check expired and the shared list has none", async () => {
    checkedAgo(50_000);
    const recheckAccess = () => {
      checkedTools.clear();
      clock.advance(14_000);
      return Promise.resolve(anAccess());
    };

    await expect(call({ recheckAccess })).rejects.toMatchObject({
      code: ErrorCodes.GATEWAY_UNAVAILABLE,
    });
    expectHandshakeThenNothingForwarded();
  });

  it.each([
    ["a changed definition", CHANGED],
    ["no such tool", null],
  ])("forwards nothing when a newer check in the shared list knows %s", async (_name, hashes) => {
    checkedAgo(10_000);
    const recheckAccess = () => {
      checkedAgo(0, hashes);
      return Promise.resolve(anAccess());
    };

    await expect(call({ recheckAccess })).rejects.toMatchObject({ code: ErrorCodes.TOOL_HELD });
    expectHandshakeThenNothingForwarded();
  });

  it("goes by its own check when the one in the shared list is older", async () => {
    const recheckAccess = () => {
      checkedAgo(10_000, CHANGED);
      return Promise.resolve(anAccess());
    };

    await expect(call({ recheckAccess })).resolves.toEqual(upstreamMcp.answer);
  });

  it("forwards nothing when another policy was published during the handshake", async () => {
    const newer = anAccess({ policyVersionId: "policy-newer" });

    await expect(call({ recheckAccess: () => Promise.resolve(newer) })).rejects.toMatchObject({
      code: ErrorCodes.GATEWAY_UNAVAILABLE,
    });
    expectHandshakeThenNothingForwarded();
  });

  it.each([
    ...TOOL_LABELS.map(
      (label) =>
        [
          `the label ${label}`,
          () => {
            const labels = aToolLabels({ [label]: true });
            return anAccess({ upstream: { tools: [aTool({ labels })] } });
          },
        ] as const,
    ),
    ["the tool id", () => anAccess({ upstream: { tools: [aTool({ id: OTHER_TOOL_ID })] } })],
    ["the upstream name", () => anAccess({ upstream: { name: "gitlab" } })],
    ["the agent name", () => anAccess({ agent: { name: "billing-bot" } })],
    ["the agent environment", () => anAccess({ agent: { environment: "staging" } })],
    [
      "the policy under the same version id",
      () => anAccess({ policyBundle: aPolicyBundle("other policy bytes") }),
    ],
  ] as const)("forwards nothing when %s changes during the handshake", async (_name, changed) => {
    await expect(call({ recheckAccess: () => Promise.resolve(changed()) })).rejects.toMatchObject({
      code: ErrorCodes.GATEWAY_UNAVAILABLE,
    });
    expectHandshakeThenNothingForwarded();
    expect(verdictClient.requests).toHaveLength(1);
  });

  it("asks again when a label changes during the handshake", async () => {
    const labels = aToolLabels({ sendsExternal: true });
    const changed = anAccess({ upstream: { tools: [aTool({ labels })] } });

    await expect(call({ recheckAccess: () => Promise.resolve(changed) })).rejects.toMatchObject({
      code: ErrorCodes.GATEWAY_UNAVAILABLE,
    });
    await call({ access: changed });

    expect(verdictClient.requests).toMatchObject([
      { toolLabels: aToolLabels() },
      { toolLabels: labels },
    ]);
    expect(upstreamMcp.called).toHaveLength(1);
  });

  it("forwards a call when a newer config changed nothing that was judged", async () => {
    const otherTool = (writesData: boolean) =>
      aTool({ id: OTHER_TOOL_ID, name: "other_tool", labels: aToolLabels({ writesData }) });
    const access = anAccess({ upstream: { tools: [aTool(), otherTool(false)] } });
    const newer = anAccess({
      configVersion: 8n,
      upstream: { credentialVersion: 2, tools: [aTool(), otherTool(true)] },
    });

    await expect(call({ access, recheckAccess: () => Promise.resolve(newer) })).resolves.toEqual(
      upstreamMcp.answer,
    );
    expect(upstreamMcp.called).toHaveLength(1);
    expect(verdictClient.requests).toHaveLength(1);
  });

  it("asks for access only after the handshake and before the call is sent", async () => {
    const recheckAccess = () => {
      log.add("access.recheck");
      return Promise.resolve(anAccess());
    };

    await call({ recheckAccess });

    const steps = ["upstream.prepareCall", "access.recheck", "upstream.callTool"];
    expect(log.events.filter((event) => steps.includes(event))).toEqual(steps);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.held).toBe(0);
  });

  it("prepares the call only after the verdict is allow", async () => {
    await call();

    const steps = ["verdict", "upstream.prepareCall", "upstream.callTool"];
    expect(log.events.filter((event) => steps.includes(event))).toEqual(steps);
  });

  it("starts no handshake when the verdict is block", async () => {
    verdictClient.answers(Verdicts.BLOCK);

    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.POLICY_BLOCKED });
    expect(log.events).not.toContain("upstream.prepareCall");
    expectNothingForwarded();
  });

  it("does not ask for access again when no handshake was needed", async () => {
    upstreamMcp.needsPreparation = false;
    let rechecks = 0;
    const recheckAccess = () => {
      rechecks += 1;
      return Promise.resolve(anAccess());
    };

    await call({ recheckAccess });

    expect(rechecks).toBe(0);
    expect(upstreamMcp.called).toHaveLength(1);
  });

  it("forwards nothing when the handshake fails", async () => {
    const failure = new Error("handshake failed");
    upstreamMcp.failures.prepareCall = failure;

    await expect(call()).rejects.toBe(failure);
    expectHandshakeThenNothingForwarded();
  });
});

it.each([
  ["alone", (foreign: Error) => foreign],
  ["wrapped", (foreign: Error) => EdgeGatewayErrors.gatewayUnavailable(foreign)],
])("never puts the text of a foreign verdict error into its own error (%s)", async (_n, wrap) => {
  checkedAgo(0);
  verdictClient.rejects(wrap(new Error(`refused {"query":"bug"}`)));

  const error: unknown = await call().catch((thrown: unknown) => thrown);

  expect(inspect(error, { depth: 10 })).not.toContain("bug");
  expect(error).toMatchObject({
    code: ErrorCodes.GATEWAY_UNAVAILABLE,
    cause: { message: "The verdict client failed: Error" },
  });
});
