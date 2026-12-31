import { createHash } from "node:crypto";
import { inspect } from "node:util";
import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import {
  AgentStatus,
  AuthType,
  CredentialState,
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
  type Agent as AgentMessage,
  type Grant as GrantMessage,
  type Header,
  type Tool as ToolMessage,
  type Upstream as UpstreamMessage,
  type WorkspaceConfig as WorkspaceConfigMessage,
} from "@vetoflux/proto";
import { describe, expect, it } from "vitest";
import {
  aBundleMessage,
  aGrantMessage,
  aHeaderMessage,
  aKeyMessage,
  aToolMessage,
  anAgentMessage,
  anUpstreamMessage,
} from "../../../../test/builders/bundle-message.builder.ts";
import {
  AGENT_ID,
  UPSTREAM_ID,
  WORKSPACE_ID,
  aPolicyBundle,
  aSealedCredential,
  aToolLabels,
  fakeHash,
} from "../../../../test/builders/workspace-config.builder.ts";
import type { Agent } from "../../../domain/entities/agent.entity.ts";
import type { Upstream } from "../../../domain/entities/upstream.entity.ts";
import { AgentStatuses } from "../../../domain/enums/agent-status.enum.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import { CredentialStates } from "../../../domain/enums/credential-state.enum.ts";
import { KeyModes } from "../../../domain/enums/key-mode.enum.ts";
import { ToolScopes } from "../../../domain/enums/tool-scope.enum.ts";
import { ToolStatuses } from "../../../domain/enums/tool-status.enum.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../../../domain/enums/upstream-status.enum.ts";
import { UpstreamTransports } from "../../../domain/enums/upstream-transport.enum.ts";
import { WorkspaceStatuses } from "../../../domain/enums/workspace-status.enum.ts";
import { UpstreamName } from "../../../domain/value-objects/upstream-name.value-object.ts";
import { toWorkspaceConfig } from "./workspace-config.mapper.ts";

const UNKNOWN: number = 99;
const PRIVATE_VALUE = "zz-private-value";

function refusal(message: WorkspaceConfigMessage): DomainError {
  try {
    toWorkspaceConfig(message);
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    expect(error).toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    return error as DomainError;
  }
  throw new Error("expected the bundle to be refused");
}

const withHeader = (overrides: Partial<Header>) =>
  aBundleMessage({ header: aHeaderMessage(overrides) });
const withAgent = (overrides: Partial<AgentMessage>) =>
  aBundleMessage({ agents: [anAgentMessage(overrides)] });
const withGrant = (overrides: Partial<GrantMessage>) =>
  withAgent({ grants: [aGrantMessage(overrides)] });
const withUpstream = (overrides: Partial<UpstreamMessage>) =>
  aBundleMessage({ upstreams: [anUpstreamMessage(overrides)] });
const withTool = (overrides: Partial<ToolMessage>) =>
  withUpstream({ tools: [aToolMessage(overrides)] });

const llmProvider = (overrides: Partial<UpstreamMessage> = {}) =>
  withUpstream({
    kind: UpstreamKind.UPSTREAM_KIND_LLM_PROVIDER,
    provider: LlmProvider.LLM_PROVIDER_OPENAI,
    baseUrl: "https://llm.example.test",
    transport: Transport.TRANSPORT_UNSPECIFIED,
    tools: [],
    ...overrides,
  });

const localMcp = (overrides: Partial<UpstreamMessage> = {}) =>
  withUpstream({
    kind: UpstreamKind.UPSTREAM_KIND_MCP_LOCAL,
    baseUrl: "",
    transport: Transport.TRANSPORT_STDIO,
    authType: AuthType.AUTH_TYPE_NONE,
    credentialState: CredentialState.CREDENTIAL_STATE_NONE,
    credential: undefined,
    credentialVersion: 0,
    ...overrides,
  });

const withPolicy = (bytes: Uint8Array, hash: Uint8Array) =>
  aBundleMessage({
    header: aHeaderMessage({ policyVersionId: "policy-1", policyBundleHash: Buffer.from(hash) }),
    policyBundle: Buffer.from(bytes),
  });

const RISK_LABELS = ["readsPrivate", "readsUntrusted", "sendsExternal", "writesData"] as const;

const riskLabels = (value: boolean) => ({
  readsPrivate: value,
  readsUntrusted: value,
  sendsExternal: value,
  writesData: value,
});

function mappedAgent(message: WorkspaceConfigMessage): Agent {
  const agent = toWorkspaceConfig(message).agentById(AGENT_ID);
  if (agent === null) {
    throw new Error("the agent was not mapped");
  }
  return agent;
}

function mappedUpstream(message: WorkspaceConfigMessage): Upstream {
  const upstream = toWorkspaceConfig(message).upstreamByName(UpstreamName.create("github"));
  if (upstream === null) {
    throw new Error("the upstream was not mapped");
  }
  return upstream;
}

describe("toWorkspaceConfig", () => {
  describe("blocks on an unknown or unset required enum", () => {
    const cases: [string, (value: number) => WorkspaceConfigMessage][] = [
      ["workspace status", (v) => withHeader({ status: v as WorkspaceStatus })],
      ["fail mode for write tools", (v) => withHeader({ failModeWriteTools: v as FailMode })],
      ["fail mode for read tools", (v) => withHeader({ failModeReadTools: v as FailMode })],
      ["agent status", (v) => withAgent({ status: v as AgentStatus })],
      ["agent environment", (v) => withAgent({ environment: v as Environment })],
      ["key mode", (v) => withAgent({ keys: [aKeyMessage({ mode: v as KeyMode })] })],
      ["tool scope", (v) => withGrant({ toolScope: v as ToolScope })],
      ["upstream kind", (v) => withUpstream({ kind: v as UpstreamKind })],
      ["auth type", (v) => withUpstream({ authType: v as AuthType })],
      ["upstream status", (v) => withUpstream({ status: v as UpstreamStatus })],
      [
        "credential state",
        (v) => withUpstream({ credentialState: v as CredentialState, credential: undefined }),
      ],
      ["tool status", (v) => withTool({ status: v as ToolStatus })],
    ];

    describe.each(cases)("%s", (_name, build) => {
      it.each([0, UNKNOWN])("refuses the number %i", (value) => {
        refusal(build(value));
      });
    });

    it("refuses an unset transport on a remote MCP upstream", () => {
      refusal(withUpstream({ transport: Transport.TRANSPORT_UNSPECIFIED }));
    });

    it("accepts an unset transport on an LLM provider", () => {
      expect(mappedUpstream(llmProvider()).transport).toBeNull();
    });

    it("refuses an unknown transport on every kind of upstream", () => {
      refusal(withUpstream({ transport: UNKNOWN as Transport }));
      refusal(llmProvider({ transport: UNKNOWN as Transport }));
    });

    it("refuses an unset provider on an LLM provider", () => {
      refusal(llmProvider({ provider: LlmProvider.LLM_PROVIDER_UNSPECIFIED }));
    });

    it("accepts an unset provider on an MCP upstream", () => {
      const message = withUpstream({ provider: LlmProvider.LLM_PROVIDER_UNSPECIFIED });

      expect(mappedUpstream(message).kind).toBe(UpstreamKinds.MCP_REMOTE);
    });

    it("refuses an unknown provider on every kind of upstream", () => {
      refusal(llmProvider({ provider: UNKNOWN as LlmProvider }));
      refusal(withUpstream({ provider: UNKNOWN as LlmProvider }));
    });
  });

  describe("maps every known enum number", () => {
    it.each([
      [WorkspaceStatus.WORKSPACE_STATUS_ACTIVE, WorkspaceStatuses.ACTIVE],
      [WorkspaceStatus.WORKSPACE_STATUS_SUSPENDED, WorkspaceStatuses.SUSPENDED],
      [WorkspaceStatus.WORKSPACE_STATUS_ARCHIVED, WorkspaceStatuses.ARCHIVED],
    ])("workspace status %i to %s", (status, expected) => {
      expect(toWorkspaceConfig(withHeader({ status })).status).toBe(expected);
    });

    it.each([
      [AgentStatus.AGENT_STATUS_ACTIVE, AgentStatuses.ACTIVE],
      [AgentStatus.AGENT_STATUS_PAUSED, AgentStatuses.PAUSED],
    ])("agent status %i to %s", (status, expected) => {
      expect(mappedAgent(withAgent({ status })).status).toBe(expected);
    });

    it.each([
      [KeyMode.KEY_MODE_LIVE, KeyModes.LIVE],
      [KeyMode.KEY_MODE_TEST, KeyModes.TEST],
    ])("key mode %i to %s", (mode, expected) => {
      const agent = mappedAgent(withAgent({ keys: [aKeyMessage({ mode })] }));

      expect(agent.keys.map((entry) => entry.mode)).toEqual([expected]);
    });

    it.each([
      [ToolScope.TOOL_SCOPE_ALL, ToolScopes.ALL, []],
      [ToolScope.TOOL_SCOPE_LISTED, ToolScopes.LISTED, ["search_issues"]],
    ])("tool scope %i to %s", (toolScope, expected, allowedToolNames) => {
      const agent = mappedAgent(withGrant({ toolScope, allowedToolNames }));

      expect(agent.grantFor(UPSTREAM_ID)).toEqual({
        upstreamId: UPSTREAM_ID,
        toolScope: expected,
        allowedToolNames,
      });
    });

    it.each([
      [UpstreamKinds.MCP_REMOTE, withUpstream({})],
      [UpstreamKinds.MCP_LOCAL, localMcp()],
      [UpstreamKinds.LLM_PROVIDER, llmProvider()],
    ])("upstream kind %s", (expected, message) => {
      expect(mappedUpstream(message).kind).toBe(expected);
    });

    it.each([
      [UpstreamTransports.STREAMABLE_HTTP, Transport.TRANSPORT_STREAMABLE_HTTP],
      [UpstreamTransports.SSE, Transport.TRANSPORT_SSE],
    ])("transport %s", (expected, transport) => {
      expect(mappedUpstream(withUpstream({ transport })).transport).toBe(expected);
    });

    it("transport stdio", () => {
      expect(mappedUpstream(localMcp()).transport).toBe(UpstreamTransports.STDIO);
    });

    it.each([
      [AuthTypes.BEARER, withUpstream({ authType: AuthType.AUTH_TYPE_BEARER })],
      [AuthTypes.BASIC, withUpstream({ authType: AuthType.AUTH_TYPE_BASIC })],
      [
        AuthTypes.CUSTOM_HEADER,
        withUpstream({
          authType: AuthType.AUTH_TYPE_CUSTOM_HEADER,
          authHeaderName: "x-api-key",
        }),
      ],
      [AuthTypes.NONE, localMcp()],
    ])("auth type %s", (expected, message) => {
      expect(mappedUpstream(message).authType).toBe(expected);
    });

    it.each([
      [UpstreamStatus.UPSTREAM_STATUS_ACTIVE, UpstreamStatuses.ACTIVE],
      [UpstreamStatus.UPSTREAM_STATUS_UNREACHABLE, UpstreamStatuses.UNREACHABLE],
      [UpstreamStatus.UPSTREAM_STATUS_DISABLED, UpstreamStatuses.DISABLED],
    ])("upstream status %i to %s", (status, expected) => {
      expect(mappedUpstream(withUpstream({ status })).status).toBe(expected);
    });

    it.each([
      [CredentialStates.SEALED, withUpstream({})],
      [CredentialStates.NONE, localMcp()],
      [
        CredentialStates.UNAVAILABLE,
        withUpstream({
          credentialState: CredentialState.CREDENTIAL_STATE_UNAVAILABLE,
          credential: undefined,
        }),
      ],
    ])("credential state %s", (expected, message) => {
      expect(mappedUpstream(message).credentialState).toBe(expected);
    });

    it.each([
      [ToolStatus.TOOL_STATUS_ACTIVE, ToolStatuses.ACTIVE],
      [ToolStatus.TOOL_STATUS_HELD, ToolStatuses.HELD],
      [ToolStatus.TOOL_STATUS_DISABLED, ToolStatuses.DISABLED],
    ])("tool status %i to %s", (status, expected) => {
      expect(mappedUpstream(withTool({ status })).tool("search_issues")?.status).toBe(expected);
    });

    it.each([FailMode.FAIL_MODE_CLOSED, FailMode.FAIL_MODE_OPEN])(
      "accepts fail mode %i",
      (mode) => {
        const message = withHeader({ failModeWriteTools: mode, failModeReadTools: mode });

        expect(toWorkspaceConfig(message).version.value).toBe(7n);
      },
    );

    it.each([
      [Environment.ENVIRONMENT_PRODUCTION, "production"],
      [Environment.ENVIRONMENT_STAGING, "staging"],
      [Environment.ENVIRONMENT_DEVELOPMENT, "development"],
    ])("accepts environment %i", (environment, expected) => {
      const agent = mappedAgent(withAgent({ environment }));

      expect(agent.id).toBe(AGENT_ID);
      expect(agent.environment).toBe(expected);
    });

    it.each([
      LlmProvider.LLM_PROVIDER_OPENAI,
      LlmProvider.LLM_PROVIDER_ANTHROPIC,
      LlmProvider.LLM_PROVIDER_GEMINI,
    ])("accepts LLM provider %i", (provider) => {
      expect(mappedUpstream(llmProvider({ provider })).kind).toBe(UpstreamKinds.LLM_PROVIDER);
    });
  });

  describe("header", () => {
    it("refuses a bundle without a header", () => {
      refusal(aBundleMessage({ header: undefined }));
    });

    it("refuses a workspace id that is not a UUID", () => {
      refusal(withHeader({ workspaceId: "not-a-uuid" }));
    });

    it("refuses version 0", () => {
      refusal(withHeader({ configVersion: 0n }));
    });

    it("maps the workspace id and an exact version above 2^53", () => {
      const config = toWorkspaceConfig(withHeader({ configVersion: 9_007_199_254_740_993n }));

      expect(config.workspaceId.value).toBe(WORKSPACE_ID);
      expect(config.version.value).toBe(9_007_199_254_740_993n);
    });

    it("reads an empty policy version id as null", () => {
      expect(toWorkspaceConfig(aBundleMessage()).policyVersionId).toBeNull();
    });

    it("keeps a published policy version id", () => {
      const config = toWorkspaceConfig(withHeader({ policyVersionId: "policy-1" }));

      expect(config.policyVersionId).toBe("policy-1");
    });
  });

  describe("upstreams and tools", () => {
    it("reads an empty base URL and header name as null", () => {
      const upstream = mappedUpstream(localMcp({ baseUrl: "", authHeaderName: "" }));

      expect(upstream.baseUrl).toBeNull();
      expect(upstream.authHeaderName).toBeNull();
    });

    it("copies the sealed credential and its version", () => {
      const upstream = mappedUpstream(withUpstream({ credentialVersion: 3 }));

      expect(upstream.credential).toEqual(aSealedCredential());
      expect(upstream.credentialVersion).toBe(3);
    });

    it("maps both approved hashes", () => {
      const tool = mappedUpstream(aBundleMessage()).tool("search_issues");

      expect(tool?.approved).toEqual({ descriptionHash: fakeHash(2), schemaHash: fakeHash(3) });
    });

    it("reads two empty approved hashes as never approved", () => {
      const message = withTool({
        approvedDescriptionHash: Buffer.alloc(0),
        approvedSchemaHash: Buffer.alloc(0),
      });

      expect(mappedUpstream(message).tool("search_issues")?.approved).toBeNull();
    });

    it.each<[string, Partial<ToolMessage>]>([
      ["description", { approvedDescriptionHash: Buffer.alloc(0) }],
      ["schema", { approvedSchemaHash: Buffer.alloc(0) }],
    ])("refuses a tool with only the %s hash missing", (_name, overrides) => {
      refusal(withTool(overrides));
    });
  });

  describe("tool labels", () => {
    const labelsOf = (overrides: Partial<ToolMessage>) =>
      mappedUpstream(withTool(overrides)).tool("search_issues")?.labels;

    it("reads every unset risk label as true, and an unset canReceivePii as false", () => {
      expect(labelsOf({})).toEqual(aToolLabels(riskLabels(true)));
    });

    it.each(RISK_LABELS)("keeps %s set to false while the unset ones stay true", (label) => {
      const expected = { ...riskLabels(true), [label]: false };

      expect(labelsOf({ [label]: false })).toEqual(aToolLabels(expected));
    });

    it.each(RISK_LABELS)("keeps %s set to true among labels set to false", (label) => {
      const sent = { ...riskLabels(false), [label]: true };

      expect(labelsOf(sent)).toEqual(aToolLabels(sent));
    });

    it.each([true, false])("takes canReceivePii %s as sent", (canReceivePii) => {
      const sent = { ...riskLabels(false), canReceivePii };

      expect(labelsOf(sent)).toEqual(aToolLabels(sent));
    });
  });

  describe("policy bundle", () => {
    const { bytes, hash } = aPolicyBundle();
    const none = new Uint8Array(0);

    it("reads no policy bytes and no hash as no policy bundle", () => {
      expect(toWorkspaceConfig(aBundleMessage()).policyBundle).toBeNull();
    });

    it("loads a published policy version id that has no policy bytes yet", () => {
      const config = toWorkspaceConfig(withHeader({ policyVersionId: "policy-1" }));

      expect(config.policyVersionId).toBe("policy-1");
      expect(config.policyBundle).toBeNull();
    });

    it("keeps the exact policy bytes that match their hash", () => {
      const config = toWorkspaceConfig(withPolicy(bytes, hash));

      expect(config.policyBundle).toEqual(aPolicyBundle());
    });

    describe("refuses a config whose policy bytes do not match the hash", () => {
      it.each<[string, Uint8Array, Uint8Array]>([
        ["another hash", bytes, fakeHash(9)],
        ["one byte changed", bytes.map((byte, i) => (i === 0 ? byte ^ 1 : byte)), hash],
        ["bytes without a hash", bytes, none],
        ["a hash without bytes", none, hash],
        ["the hash of no bytes, without bytes", none, aPolicyBundle(none).hash],
        ["a hash of 31 bytes", bytes, hash.subarray(0, 31)],
        ["a hash of 33 bytes", bytes, Buffer.concat([hash, Buffer.alloc(1)])],
      ])("%s", (_name, sentBytes, sentHash) => {
        refusal(withPolicy(sentBytes, sentHash));
      });
    });

    it("keeps the policy bytes and both hashes out of the error text", () => {
      const planted = Buffer.from(PRIVATE_VALUE);
      const sentHash = Buffer.alloc(32, 0x5a);
      const realHash = createHash("sha256").update(planted).digest();

      const error = refusal(withPolicy(planted, sentHash));

      const text = inspect(error, { depth: Infinity, showHidden: true });
      for (const value of [planted, sentHash, realHash]) {
        const spacedHex = value.toString("hex").replace(/(..)(?=.)/g, "$1 ");
        expect(text).not.toContain(value.toString("hex"));
        expect(text).not.toContain(value.toString("base64"));
        expect(text).not.toContain(spacedHex);
      }
      expect(text).not.toContain(PRIVATE_VALUE);
    });
  });

  describe("agent keys", () => {
    const expiryOf = (seconds: bigint, nanos: number) =>
      mappedAgent(withAgent({ keys: [aKeyMessage({ expiresAt: { seconds, nanos } })] })).keys[0]
        ?.expiresAt;

    it.each([0, 31, 33])("refuses a key hash of %i bytes", (length) => {
      refusal(withAgent({ keys: [aKeyMessage({ keyHash: Buffer.alloc(length, 1) })] }));
    });

    it("reads an unset expiry as null", () => {
      expect(mappedAgent(aBundleMessage()).keys).toEqual([
        { hash: fakeHash(1), mode: KeyModes.LIVE, expiresAt: null },
      ]);
    });

    it("maps a set expiry to the exact time", () => {
      expect(expiryOf(1_800_000_000n, 123_000_000)).toEqual(new Date(1_800_000_000_123));
    });

    it("rounds a fraction of a millisecond down, so a key never lives longer", () => {
      expect(expiryOf(1_800_000_000n, 123_999_999)).toEqual(new Date(1_800_000_000_123));
    });

    it.each([9_000_000_000_000_000n, -9_000_000_000_000_000n])(
      "refuses an expiry of %s seconds",
      (seconds) => {
        refusal(withAgent({ keys: [aKeyMessage({ expiresAt: { seconds, nanos: 0 } })] }));
      },
    );
  });

  it.each<[string, WorkspaceConfigMessage]>([
    ["workspace id", withHeader({ workspaceId: PRIVATE_VALUE })],
    ["agent name", withAgent({ name: PRIVATE_VALUE, status: UNKNOWN as AgentStatus })],
    [
      "upstream name",
      aBundleMessage({
        upstreams: [
          anUpstreamMessage({ name: PRIVATE_VALUE }),
          anUpstreamMessage({ id: AGENT_ID, name: PRIVATE_VALUE }),
        ],
      }),
    ],
    ["tool name", withTool({ name: PRIVATE_VALUE, approvedSchemaHash: Buffer.alloc(0) })],
    [
      "base URL",
      withUpstream({
        baseUrl: `https://${PRIVATE_VALUE}.test`,
        transport: Transport.TRANSPORT_STDIO,
      }),
    ],
  ])("keeps the %s out of the error text", (_name, message) => {
    const error = refusal(message);

    const text = inspect([error.message, error.cause], { depth: Infinity, showHidden: true });
    expect(text).not.toContain(PRIVATE_VALUE);
  });
});
