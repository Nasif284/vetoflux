import { timingSafeEqual } from "node:crypto";
import { ErrorCodes } from "@vetoflux/errors";
import { beforeEach, describe, expect, it } from "vitest";
import {
  aTool,
  anAccess,
  fakeHash,
  UPSTREAM_ID,
  WORKSPACE_ID,
} from "../../../test/builders/workspace-config.builder.ts";
import { EventLog } from "../../../test/fakes/services/event-log.ts";
import { FakeAnswerBytes } from "../../../test/fakes/services/fake-answer-bytes.ts";
import { FakeCredentialOpener } from "../../../test/fakes/services/fake-credential-opener.ts";
import { FakeListCursor } from "../../../test/fakes/services/fake-list-cursor.ts";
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
import { ProtocolVersions } from "../../domain/enums/protocol-version.enum.ts";
import { ToolScopes } from "../../domain/enums/tool-scope.enum.ts";
import { ToolStatuses } from "../../domain/enums/tool-status.enum.ts";
import { UpstreamStatuses } from "../../domain/enums/upstream-status.enum.ts";
import { ToolRules } from "../../domain/services/tool-rules.ts";
import type { IListToolsInput } from "../ports/use-cases/list-tools.use-case.port.ts";
import { ListToolsUseCase } from "./list-tools.use-case.ts";

const START = new Date("2026-12-30T12:00:00.000Z");
const BASE_URL = "https://mcp.example.test/mcp";
const SESSION = { upstreamSessionId: "u-1", protocolVersion: ProtocolVersions.V2025_06_18 };
const APPROVED = { descriptionHash: fakeHash(2), schemaHash: fakeHash(3) };
const DEFINITION = {
  name: "search_issues",
  description: "Search issues",
  inputSchema: { type: "object" },
};
const CHANGE = {
  workspaceId: WORKSPACE_ID,
  upstreamId: UPSTREAM_ID,
  toolIds: [aTool().id],
  configVersion: "7",
};

const OWNER = {
  workspaceId: WORKSPACE_ID,
  agentId: anAccess().agent.id,
  upstreamId: UPSTREAM_ID,
  baseUrl: BASE_URL,
};
const OPEN_SESSION = { ...SESSION, idKey: FAKE_ID_KEY };

let sessionToken: FakeSessionToken;
let listCursor: FakeListCursor;
let credentialOpener: FakeCredentialOpener;
let slots: FakeUpstreamSlots;
let upstreamMcp: FakeUpstreamMcp;
let checkedTools: InMemoryCheckedTools;
let changeReporter: RecordingToolChangeReporter;
let clock: FixedClock;
let token: string;

beforeEach(() => {
  const log = new EventLog();
  sessionToken = new FakeSessionToken();
  listCursor = new FakeListCursor();
  credentialOpener = new FakeCredentialOpener(log);
  slots = new FakeUpstreamSlots();
  upstreamMcp = new FakeUpstreamMcp(log);
  checkedTools = new InMemoryCheckedTools();
  changeReporter = new RecordingToolChangeReporter();
  clock = new FixedClock(START);
  token = sessionToken.seal(SESSION, OWNER);
});

function list(
  overrides: Partial<IListToolsInput> = {},
  fingerprinter = new FakeToolFingerprinter(),
) {
  return new ListToolsUseCase({
    sessionToken,
    listCursor,
    credentialOpener,
    slots,
    answerBytes: new FakeAnswerBytes(),
    upstreamMcp,
    fingerprinter,
    checkedTools,
    changeReporter,
    rules: new ToolRules({ sameBytes: (a, b) => timingSafeEqual(a, b) }),
    clock,
  }).execute({
    access: anAccess(),
    sessionToken: token,
    cursor: null,
    signal: new AbortController().signal,
    ...overrides,
  });
}

function upstreamLists(...tools: unknown[]): void {
  upstreamMcp.pageFor = () => ({ tools, nextCursor: null });
}

function lastCheckOf(toolName: string) {
  return checkedTools.find({
    workspaceId: WORKSPACE_ID,
    upstreamId: UPSTREAM_ID,
    baseUrl: BASE_URL,
    toolName,
  });
}

function expectNothingContacted(): void {
  expect(credentialOpener.opened).toEqual([]);
  expect(upstreamMcp.targets).toEqual([]);
  expect(slots.held).toBe(0);
}

describe("ListToolsUseCase access to the upstream", () => {
  it("refuses a request without a session token", async () => {
    await expect(list({ sessionToken: null })).rejects.toMatchObject({
      code: ErrorCodes.VALIDATION_FAILED,
    });
    expectNothingContacted();
  });

  it("answers not found for a session token that does not open", async () => {
    sessionToken.refusesAll = true;

    await expect(list()).rejects.toMatchObject({ code: ErrorCodes.NOT_FOUND });
    expectNothingContacted();
  });

  it("answers unreachable for a disabled upstream before taking a slot or the credential", async () => {
    const access = anAccess({ upstream: { status: UpstreamStatuses.DISABLED } });

    await expect(list({ access })).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_UNREACHABLE,
    });
    expect(slots.acquiredFor).toEqual([]);
    expectNothingContacted();
  });

  it("answers unavailable when no upstream slot is left", async () => {
    slots.empty = true;

    await expect(list()).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    expectNothingContacted();
  });

  it("sends nothing upstream when the credential cannot be opened", async () => {
    credentialOpener.failing = true;

    await expect(list()).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    expect(upstreamMcp.listed).toEqual([]);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.held).toBe(0);
  });

  it("gives back the slot and closes the connection when the upstream fails", async () => {
    const failure = new Error("upstream down");
    upstreamMcp.failures.listTools = failure;

    await expect(list()).rejects.toBe(failure);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.held).toBe(0);
  });

  it("contacts nothing when the signal is already aborted", async () => {
    await expect(list({ signal: AbortSignal.abort() })).rejects.toThrow();
    expect(upstreamMcp.targets).toEqual([]);
    expect(slots.held).toBe(0);
  });

  it("connects with the credential and signal in the agent's session, then releases", async () => {
    const controller = new AbortController();

    await list({ signal: controller.signal });

    expect(upstreamMcp.listed).toEqual([{ session: OPEN_SESSION, cursor: null }]);
    expect(upstreamMcp.targets[0]?.credential).toBe(credentialOpener.returned[0]);
    controller.abort();
    expect(upstreamMcp.targets[0]?.signal.aborted).toBe(true);
    expect(upstreamMcp.open).toBe(0);
    expect(slots.released).toBe(1);
  });
});

describe("ListToolsUseCase filtering", () => {
  it.each([
    ["a held tool", { tools: [aTool({ status: ToolStatuses.HELD })] }],
    ["a disabled tool", { tools: [aTool({ status: ToolStatuses.DISABLED })] }],
    ["a tool without approved hashes", { tools: [aTool({ approved: null })] }],
    ["a tool the config does not know", { tools: [] }],
  ])("leaves out %s", async (_case, upstream) => {
    const result = await list({ access: anAccess({ upstream }) });

    expect(result.tools).toEqual([]);
    expect(changeReporter.reported).toEqual([]);
  });

  it("leaves out a tool outside a listed grant", async () => {
    const access = anAccess({
      grant: { toolScope: ToolScopes.LISTED, allowedToolNames: ["other_tool"] },
    });

    const result = await list({ access });

    expect(result.tools).toEqual([]);
  });

  it.each([
    ["the description changed", aRawTool({ descriptionFill: 9 })],
    ["the schema changed", aRawTool({ schemaFill: 9 })],
    ["the definition cannot be hashed", aRawTool({ unhashable: true })],
  ])("leaves out and reports a tool when %s", async (_case, raw) => {
    upstreamLists(raw);

    const result = await list();

    expect(result.tools).toEqual([]);
    expect(changeReporter.reported).toEqual([CHANGE]);
  });

  it("leaves out entries that have no usable name", async () => {
    upstreamLists(null, "search_issues", 7, {}, { name: 5 });

    const result = await list();

    expect(result.tools).toEqual([]);
  });

  it.each([
    ["the approved one first", [aRawTool(), aRawTool({ descriptionFill: 9 })]],
    ["the approved one last", [aRawTool({ descriptionFill: 9 }), aRawTool()]],
    ["two identical entries", [aRawTool(), aRawTool()]],
  ])("leaves out a name that appears twice, %s", async (_case, tools) => {
    upstreamLists(...tools);

    const result = await list();

    expect(result.tools).toEqual([]);
    expect(lastCheckOf("search_issues")).toEqual({ hashes: null, checkedAt: START });
    expect(changeReporter.reported).toContainEqual(CHANGE);
  });

  it("returns only the name and the hashed fields of a callable tool", async () => {
    upstreamLists(aRawTool(), aRawTool({ name: "unknown_tool" }));

    const result = await list();

    expect(result.tools).toEqual([DEFINITION]);
    expect(changeReporter.reported).toEqual([]);
  });

  it("returns a tool that a listed grant names", async () => {
    const access = anAccess({
      grant: { toolScope: ToolScopes.LISTED, allowedToolNames: ["search_issues"] },
    });

    const result = await list({ access });

    expect(result.tools).toEqual([DEFINITION]);
  });

  it("asks for one upstream page with the agent's cursor and returns the next one", async () => {
    upstreamMcp.pageFor = () => ({ tools: [aRawTool()], nextCursor: "page-3" });

    const result = await list({ cursor: listCursor.seal("page-2", OWNER, OPEN_SESSION) });

    expect(upstreamMcp.listed.map(({ cursor }) => cursor)).toEqual(["page-2"]);
    expect(result.nextCursor).not.toBe("page-3");
    expect(listCursor.open(result.nextCursor ?? "", OWNER, OPEN_SESSION)).toBe("page-3");
  });

  it("refuses a cursor that does not open, and contacts nothing", async () => {
    const foreign = listCursor.seal("page-2", { ...OWNER, agentId: "agent-2" }, OPEN_SESSION);

    for (const cursor of ["page-2", foreign]) {
      await expect(list({ cursor })).rejects.toMatchObject({
        code: ErrorCodes.VALIDATION_FAILED,
      });
    }
    expect(slots.acquiredFor).toEqual([]);
    expect(upstreamMcp.targets).toEqual([]);
  });

  it("returns a null cursor after the last page", async () => {
    const result = await list();

    expect(result.nextCursor).toBeNull();
  });

  it("remembers the live hashes it saw and when", async () => {
    upstreamLists(aRawTool());
    clock.advance(5_000);

    await list();

    expect(lastCheckOf("search_issues")).toEqual({
      hashes: APPROVED,
      checkedAt: new Date(START.getTime() + 5_000),
    });
  });

  it("remembers the changed hashes, so a call is refused", async () => {
    upstreamLists(aRawTool({ descriptionFill: 9 }));

    await list();

    expect(lastCheckOf("search_issues")?.hashes).toEqual({
      descriptionHash: fakeHash(9),
      schemaHash: fakeHash(3),
    });
  });

  it("remembers that a definition cannot be hashed", async () => {
    upstreamLists(aRawTool({ unhashable: true }));

    await list();

    expect(lastCheckOf("search_issues")).toEqual({ hashes: null, checkedAt: START });
  });
});

it("hashes only tools the config knows, and a repeated one only once", async () => {
  const fingerprinter = new FakeToolFingerprinter();
  const unknown = Array.from({ length: 50 }, (_, index) => aRawTool({ name: `t${String(index)}` }));
  upstreamMcp.pageFor = () => ({
    tools: [...unknown, aRawTool(), aRawTool(), aRawTool()],
    nextCursor: null,
  });

  const { tools } = await list({}, fingerprinter);

  expect(fingerprinter.hashed).toEqual(["search_issues"]);
  expect(tools).toEqual([]);
});

it("does not let a slow list that started earlier hide a change seen since", async () => {
  const key = {
    workspaceId: WORKSPACE_ID,
    upstreamId: UPSTREAM_ID,
    baseUrl: BASE_URL,
    toolName: "search_issues",
  };
  const newer = { hashes: null, checkedAt: new Date(START.getTime() + 1_000) };
  upstreamMcp.pageFor = () => {
    checkedTools.save(key, newer);
    clock.advance(2_000);
    return { tools: [aRawTool()], nextCursor: null };
  };

  await list();

  expect(lastCheckOf("search_issues")).toEqual(newer);
});
