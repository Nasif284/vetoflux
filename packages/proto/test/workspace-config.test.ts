import { execFileSync } from "node:child_process";

import { BinaryWriter } from "@bufbuild/protobuf/wire";
import { describe, expect, it } from "vitest";

import {
  AgentStatus,
  AuthType,
  CredentialState,
  decodeWorkspaceConfig,
  encodeWorkspaceConfig,
  Environment,
  FailMode,
  KeyMode,
  LlmProvider,
  ToolScope,
  ToolStatus,
  Transport,
  UpstreamKind,
  UpstreamStatus,
  WorkspaceStatus,
  type WorkspaceConfig,
} from "../src/index.ts";

type Header = NonNullable<WorkspaceConfig["header"]>;
type Agent = WorkspaceConfig["agents"][number];
type ActiveKey = Agent["keys"][number];
type Grant = Agent["grants"][number];
type Upstream = WorkspaceConfig["upstreams"][number];
type Tool = Upstream["tools"][number];

const BEYOND_SAFE_INTEGER = BigInt(Number.MAX_SAFE_INTEGER) + 2n;

function emptyHeader(): Header {
  return {
    workspaceId: "",
    configVersion: 0n,
    policyVersionId: "",
    policyBundleHash: Buffer.alloc(0),
    failModeWriteTools: FailMode.FAIL_MODE_UNSPECIFIED,
    failModeReadTools: FailMode.FAIL_MODE_UNSPECIFIED,
    publishedAt: undefined,
    timeZone: "",
    restoreLlmReplies: false,
    dailyBudgetMicros: undefined,
    status: WorkspaceStatus.WORKSPACE_STATUS_UNSPECIFIED,
  };
}

function emptyAgent(): Agent {
  return {
    id: "",
    name: "",
    environment: Environment.ENVIRONMENT_UNSPECIFIED,
    status: AgentStatus.AGENT_STATUS_UNSPECIFIED,
    dailyBudgetMicros: undefined,
    sessionBudgetMicros: undefined,
    maxIdenticalCalls: 0,
    loopWindowSeconds: 0,
    maxCallsPerMinute: 0,
    maxCallsPerDay: undefined,
    keys: [],
    grants: [],
  };
}

function emptyUpstream(): Upstream {
  return {
    id: "",
    name: "",
    kind: UpstreamKind.UPSTREAM_KIND_UNSPECIFIED,
    provider: LlmProvider.LLM_PROVIDER_UNSPECIFIED,
    baseUrl: "",
    transport: Transport.TRANSPORT_UNSPECIFIED,
    authType: AuthType.AUTH_TYPE_UNSPECIFIED,
    authHeaderName: "",
    status: UpstreamStatus.UPSTREAM_STATUS_UNSPECIFIED,
    credentialState: CredentialState.CREDENTIAL_STATE_UNSPECIFIED,
    credential: undefined,
    credentialVersion: 0,
    tools: [],
  };
}

function fullKey(): ActiveKey {
  return {
    keyHash: Buffer.alloc(32, 0x11),
    mode: KeyMode.KEY_MODE_TEST,
    expiresAt: { seconds: 1_800_000_000n, nanos: 7 },
  };
}

function fullGrant(): Grant {
  return {
    upstreamId: "0190a5b2-7c1e-7a3b-9d4e-222222222222",
    toolScope: ToolScope.TOOL_SCOPE_LISTED,
    allowedToolNames: ["search_tickets", "close_ticket"],
    allowedModels: ["model-a"],
    maxOutputTokens: 4096,
  };
}

function fullTool(): Tool {
  return {
    id: "0190a5b2-7c1e-7a3b-9d4e-444444444444",
    name: "search_tickets",
    status: ToolStatus.TOOL_STATUS_HELD,
    readsPrivate: true,
    readsUntrusted: true,
    sendsExternal: true,
    writesData: true,
    canReceivePii: true,
    approvedDescriptionHash: Buffer.alloc(32, 0x22),
    approvedSchemaHash: Buffer.alloc(32, 0x33),
  };
}

function fullConfig(): WorkspaceConfig {
  return {
    header: {
      workspaceId: "0190a5b2-7c1e-7a3b-9d4e-cccccccccccc",
      configVersion: BEYOND_SAFE_INTEGER,
      policyVersionId: "0190a5b2-7c1e-7a3b-9d4e-dddddddddddd",
      policyBundleHash: Buffer.alloc(32, 0x44),
      failModeWriteTools: FailMode.FAIL_MODE_CLOSED,
      failModeReadTools: FailMode.FAIL_MODE_OPEN,
      publishedAt: { seconds: 1_700_000_000n, nanos: 5 },
      timeZone: "Etc/UTC",
      restoreLlmReplies: true,
      dailyBudgetMicros: BEYOND_SAFE_INTEGER,
      status: WorkspaceStatus.WORKSPACE_STATUS_SUSPENDED,
    },
    agents: [
      {
        id: "0190a5b2-7c1e-7a3b-9d4e-111111111111",
        name: "support-bot",
        environment: Environment.ENVIRONMENT_STAGING,
        status: AgentStatus.AGENT_STATUS_PAUSED,
        dailyBudgetMicros: 5_000_000n,
        sessionBudgetMicros: 1_000_000n,
        maxIdenticalCalls: 3,
        loopWindowSeconds: 60,
        maxCallsPerMinute: 30,
        maxCallsPerDay: 1000,
        keys: [fullKey()],
        grants: [fullGrant()],
      },
    ],
    upstreams: [
      {
        id: "0190a5b2-7c1e-7a3b-9d4e-222222222222",
        name: "tickets",
        kind: UpstreamKind.UPSTREAM_KIND_MCP_REMOTE,
        provider: LlmProvider.LLM_PROVIDER_ANTHROPIC,
        baseUrl: "https://mcp.example.test/mcp",
        transport: Transport.TRANSPORT_STREAMABLE_HTTP,
        authType: AuthType.AUTH_TYPE_CUSTOM_HEADER,
        authHeaderName: "x-example-auth",
        status: UpstreamStatus.UPSTREAM_STATUS_UNREACHABLE,
        credentialState: CredentialState.CREDENTIAL_STATE_SEALED,
        credential: {
          ciphertext: Buffer.alloc(48, 0x55),
          nonce: Buffer.alloc(12, 0x66),
          wrappedDek: Buffer.alloc(60, 0x77),
          kekId: "local-test",
        },
        credentialVersion: 2,
        tools: [fullTool()],
      },
    ],
    policyBundle: Buffer.from("policy bundle bytes"),
  };
}

function configWith(agent: Partial<Agent>, header: Partial<Header> = {}): WorkspaceConfig {
  return {
    header: { ...emptyHeader(), ...header },
    agents: [{ ...emptyAgent(), ...agent }],
    upstreams: [],
    policyBundle: Buffer.alloc(0),
  };
}

function roundTrip(config: WorkspaceConfig): WorkspaceConfig {
  return decodeWorkspaceConfig(encodeWorkspaceConfig(config));
}

// Hand-built so the decoder sees sub-messages with no field present at all.
function bytesWithEmptySubMessages(): Uint8Array {
  const none = new Uint8Array(0);
  const agent = new BinaryWriter();
  agent.uint32(90).bytes(none);
  agent.uint32(98).bytes(none);
  const upstream = new BinaryWriter();
  upstream.uint32(106).bytes(none);
  const config = new BinaryWriter();
  config.uint32(10).bytes(none);
  config.uint32(18).bytes(agent.finish());
  config.uint32(26).bytes(upstream.finish());
  return config.finish();
}

describe("WorkspaceConfig", () => {
  it("WorkspaceConfig round-trips with every field set", () => {
    const original = fullConfig();

    const decoded = roundTrip(original);

    expect(decoded).toEqual(original);
    expect(decoded.header?.configVersion).toBe(BEYOND_SAFE_INTEGER);
  });

  it("every enum's zero value is UNSPECIFIED when a sub-message sets nothing", () => {
    const decoded = decodeWorkspaceConfig(bytesWithEmptySubMessages());

    expect(decoded.header).toMatchObject({
      failModeWriteTools: FailMode.FAIL_MODE_UNSPECIFIED,
      failModeReadTools: FailMode.FAIL_MODE_UNSPECIFIED,
      status: WorkspaceStatus.WORKSPACE_STATUS_UNSPECIFIED,
    });
    expect(decoded.agents[0]).toMatchObject({
      environment: Environment.ENVIRONMENT_UNSPECIFIED,
      status: AgentStatus.AGENT_STATUS_UNSPECIFIED,
    });
    expect(decoded.agents[0]?.keys[0]?.mode).toBe(KeyMode.KEY_MODE_UNSPECIFIED);
    expect(decoded.agents[0]?.grants[0]?.toolScope).toBe(ToolScope.TOOL_SCOPE_UNSPECIFIED);
    expect(decoded.upstreams[0]).toMatchObject({
      kind: UpstreamKind.UPSTREAM_KIND_UNSPECIFIED,
      provider: LlmProvider.LLM_PROVIDER_UNSPECIFIED,
      transport: Transport.TRANSPORT_UNSPECIFIED,
      authType: AuthType.AUTH_TYPE_UNSPECIFIED,
      status: UpstreamStatus.UPSTREAM_STATUS_UNSPECIFIED,
      credentialState: CredentialState.CREDENTIAL_STATE_UNSPECIFIED,
    });
    expect(decoded.upstreams[0]?.tools[0]?.status).toBe(ToolStatus.TOOL_STATUS_UNSPECIFIED);
  });

  it("a tool's risk labels are absent when nothing set them, not false", () => {
    const [tool] = decodeWorkspaceConfig(bytesWithEmptySubMessages()).upstreams[0]?.tools ?? [];

    expect(tool).toBeDefined();
    expect(tool?.readsPrivate).toBeUndefined();
    expect(tool?.readsUntrusted).toBeUndefined();
    expect(tool?.sendsExternal).toBeUndefined();
    expect(tool?.writesData).toBeUndefined();
    expect(tool?.canReceivePii).toBe(false);
  });

  it("a risk label set to false is still there after decoding", () => {
    const config = fullConfig();
    const [upstream] = config.upstreams;
    if (upstream === undefined) {
      throw new Error("test setup: no upstream");
    }
    upstream.tools = [{ ...fullTool(), writesData: false }];

    expect(roundTrip(config).upstreams[0]?.tools[0]?.writesData).toBe(false);
  });

  it.each<[string, Record<string, number>, string, string[]]>([
    ["FailMode", FailMode, "FAIL_MODE", ["CLOSED", "OPEN"]],
    ["WorkspaceStatus", WorkspaceStatus, "WORKSPACE_STATUS", ["ACTIVE", "SUSPENDED", "ARCHIVED"]],
    ["Environment", Environment, "ENVIRONMENT", ["PRODUCTION", "STAGING", "DEVELOPMENT"]],
    ["AgentStatus", AgentStatus, "AGENT_STATUS", ["ACTIVE", "PAUSED"]],
    ["KeyMode", KeyMode, "KEY_MODE", ["LIVE", "TEST"]],
    ["ToolScope", ToolScope, "TOOL_SCOPE", ["ALL", "LISTED"]],
    ["UpstreamKind", UpstreamKind, "UPSTREAM_KIND", ["MCP_REMOTE", "MCP_LOCAL", "LLM_PROVIDER"]],
    ["LlmProvider", LlmProvider, "LLM_PROVIDER", ["OPENAI", "ANTHROPIC", "GEMINI"]],
    ["Transport", Transport, "TRANSPORT", ["STREAMABLE_HTTP", "SSE", "STDIO"]],
    ["AuthType", AuthType, "AUTH_TYPE", ["NONE", "BEARER", "CUSTOM_HEADER", "BASIC"]],
    ["UpstreamStatus", UpstreamStatus, "UPSTREAM_STATUS", ["ACTIVE", "UNREACHABLE", "DISABLED"]],
    ["CredentialState", CredentialState, "CREDENTIAL_STATE", ["NONE", "SEALED", "UNAVAILABLE"]],
    ["ToolStatus", ToolStatus, "TOOL_STATUS", ["ACTIVE", "HELD", "DISABLED"]],
  ])("numbers %s as the proto does", (_name, actual, prefix, values) => {
    expect(actual).toEqual({
      [`${prefix}_UNSPECIFIED`]: 0,
      ...Object.fromEntries(values.map((value, index) => [`${prefix}_${value}`, index + 1])),
      UNRECOGNIZED: -1,
    });
  });

  it("keeps an unset budget or limit undefined, so it is not read as zero", () => {
    const grant: Grant = { ...fullGrant(), maxOutputTokens: undefined };

    const decoded = roundTrip(configWith({ grants: [grant] }));

    expect(decoded.header?.dailyBudgetMicros).toBeUndefined();
    expect(decoded.agents[0]?.dailyBudgetMicros).toBeUndefined();
    expect(decoded.agents[0]?.sessionBudgetMicros).toBeUndefined();
    expect(decoded.agents[0]?.maxCallsPerDay).toBeUndefined();
    expect(decoded.agents[0]?.grants[0]?.maxOutputTokens).toBeUndefined();
  });

  it("keeps an explicit zero budget or limit as zero, so it never becomes no limit", () => {
    const zeroLimits: Partial<Agent> = {
      dailyBudgetMicros: 0n,
      sessionBudgetMicros: 0n,
      maxCallsPerDay: 0,
      grants: [{ ...fullGrant(), maxOutputTokens: 0 }],
    };

    const decoded = roundTrip(configWith(zeroLimits, { dailyBudgetMicros: 0n }));

    expect(decoded.header?.dailyBudgetMicros).toBe(0n);
    expect(decoded.agents[0]?.dailyBudgetMicros).toBe(0n);
    expect(decoded.agents[0]?.sessionBudgetMicros).toBe(0n);
    expect(decoded.agents[0]?.maxCallsPerDay).toBe(0);
    expect(decoded.agents[0]?.grants[0]?.maxOutputTokens).toBe(0);
  });

  it("decodes a key without expiry with expiresAt undefined", () => {
    const decoded = roundTrip(configWith({ keys: [{ ...fullKey(), expiresAt: undefined }] }));

    expect(decoded.agents[0]?.keys[0]?.expiresAt).toBeUndefined();
  });

  it("decodes the hashes of a never-approved tool as empty", () => {
    const neverApproved: Tool = {
      ...fullTool(),
      approvedDescriptionHash: Buffer.alloc(0),
      approvedSchemaHash: Buffer.alloc(0),
    };

    const decoded = roundTrip({
      header: emptyHeader(),
      agents: [],
      upstreams: [{ ...emptyUpstream(), tools: [neverApproved] }],
      policyBundle: Buffer.alloc(0),
    });

    expect(decoded.upstreams[0]?.tools[0]?.approvedDescriptionHash).toHaveLength(0);
    expect(decoded.upstreams[0]?.tools[0]?.approvedSchemaHash).toHaveLength(0);
  });

  it("throws on truncated bytes instead of returning a partial config", () => {
    const bytes = encodeWorkspaceConfig(fullConfig());

    expect(() => decodeWorkspaceConfig(bytes.subarray(0, bytes.length - 1))).toThrow();
  });

  it.each<[string, number, Partial<WorkspaceConfig>]>([
    ["header", 1, { header: emptyHeader() }],
    ["agents", 2, { agents: [emptyAgent()] }],
    ["upstreams", 3, { upstreams: [emptyUpstream()] }],
  ])("encodes %s as field %i", (_name, fieldNumber, part) => {
    const bytes = encodeWorkspaceConfig({
      header: undefined,
      agents: [],
      upstreams: [],
      policyBundle: Buffer.alloc(0),
      ...part,
    });

    expect(Array.from(bytes)).toEqual([(fieldNumber << 3) | 2, 0]);
  });

  it("encodes policyBundle as field 6", () => {
    const bytes = encodeWorkspaceConfig({
      header: undefined,
      agents: [],
      upstreams: [],
      policyBundle: Buffer.from([1, 2]),
    });

    expect(Array.from(bytes)).toEqual([0x32, 2, 1, 2]);
  });

  it("decodes bytes without the policy field to an empty policyBundle", () => {
    const decoded = decodeWorkspaceConfig(bytesWithEmptySubMessages());

    expect(decoded.policyBundle).toEqual(Buffer.alloc(0));
  });

  it("loads under Node's own type stripping, as services import it", () => {
    const url = new URL("../src/index.ts", import.meta.url).href;
    const script = `const m = await import(${JSON.stringify(url)});
      console.log(typeof m.decodeWorkspaceConfig);`;

    const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      encoding: "utf8",
    });

    expect(output.trim()).toBe("function");
  });
});
