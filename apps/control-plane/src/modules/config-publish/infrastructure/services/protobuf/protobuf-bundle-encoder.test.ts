import { sha256 } from "@vetoflux/crypto";
import {
  AgentStatus,
  AuthType,
  CredentialState,
  decodeWorkspaceConfig,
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
} from "@vetoflux/proto";
import { describe, expect, it } from "vitest";
import {
  aConfigSnapshot,
  aSnapshotAgent,
  aSnapshotGrant,
  aSnapshotTool,
  aSnapshotUpstream,
  SNAPSHOT_AGENT_ID,
  SNAPSHOT_UPSTREAM_ID,
  SNAPSHOT_WORKSPACE_ID,
} from "../../../../../../test/builders/config-snapshot.builder.ts";
import { CredentialStates } from "../../../domain/enums/credential-state.enum.ts";
import type {
  IBundleAgent,
  IBundleContent,
  IBundleUpstream,
} from "../../../domain/value-objects/bundle-content.value-object.ts";
import type { ISnapshotWorkspace } from "../../../domain/value-objects/config-snapshot.value-object.ts";
import { ProtobufBundleEncoder } from "./protobuf-bundle-encoder.ts";

const PUBLISHED_AT = new Date("2026-12-24T10:00:00.123Z");
const EXPIRES_AT = new Date("2027-01-01T00:00:00.500Z");
const POLICY_VERSION = "0193a5e0-7b1c-7d2e-8f3a-0000000000d1";

const POLICY_BYTES = new Uint8Array([1, 2, 3, 4]);
const POLICY = { bytes: POLICY_BYTES, hash: Uint8Array.from(sha256(POLICY_BYTES)) };

const SEALED = {
  ciphertext: new Uint8Array(32).fill(1),
  nonce: new Uint8Array(12).fill(2),
  wrappedDek: new Uint8Array(60).fill(3),
  kekId: "local-gateway-1",
};

function anAgent(overrides: Partial<IBundleAgent> = {}): IBundleAgent {
  return { ...aSnapshotAgent(), keys: [], ...overrides };
}

function anUpstream(overrides: Partial<IBundleUpstream> = {}): IBundleUpstream {
  return {
    ...aSnapshotUpstream(),
    credentialState: CredentialStates.SEALED,
    credential: SEALED,
    credentialVersion: 2,
    ...overrides,
  };
}

function content(
  overrides: {
    workspace?: Partial<ISnapshotWorkspace>;
    agents?: IBundleAgent[];
    upstreams?: IBundleUpstream[];
  } = {},
): IBundleContent {
  return {
    workspace: aConfigSnapshot({ workspace: overrides.workspace ?? {} }).workspace,
    publishedAt: PUBLISHED_AT,
    agents: overrides.agents ?? [anAgent()],
    upstreams: overrides.upstreams ?? [anUpstream()],
  };
}

function decoded(bundle: IBundleContent): WorkspaceConfig {
  return decodeWorkspaceConfig(new ProtobufBundleEncoder().encode(bundle).bytes);
}

describe("ProtobufBundleEncoder", () => {
  it("gives the SHA-256 of the exact bytes", () => {
    const { bytes, hash } = new ProtobufBundleEncoder().encode(content());

    expect(hash.toBytes()).toEqual(Uint8Array.from(sha256(bytes)));
  });

  it("encodes the workspace header", () => {
    const { header } = decoded(
      content({
        workspace: {
          policyVersionId: POLICY_VERSION,
          policy: POLICY,
          timeZone: "Europe/Berlin",
          dailyBudgetMicros: 9_007_199_254_740_993n,
        },
      }),
    );

    expect(header).toEqual({
      workspaceId: SNAPSHOT_WORKSPACE_ID.value,
      configVersion: 5n,
      policyVersionId: POLICY_VERSION,
      policyBundleHash: Buffer.from(POLICY.hash),
      failModeWriteTools: FailMode.FAIL_MODE_CLOSED,
      failModeReadTools: FailMode.FAIL_MODE_OPEN,
      publishedAt: { seconds: 1_798_106_400n, nanos: 123_000_000 },
      timeZone: "Europe/Berlin",
      restoreLlmReplies: true,
      dailyBudgetMicros: 9_007_199_254_740_993n,
      status: WorkspaceStatus.WORKSPACE_STATUS_ACTIVE,
    });
  });

  it("encodes no version id, bytes or hash without an active policy version", () => {
    const { header, policyBundle } = decoded(
      content({ workspace: { policyVersionId: null, policy: null } }),
    );

    expect([header?.policyVersionId, header?.policyBundleHash, policyBundle]).toEqual([
      "",
      Buffer.alloc(0),
      Buffer.alloc(0),
    ]);
  });

  it("encodes the active policy's exact bytes and hash with its version id", () => {
    const { header, policyBundle } = decoded(
      content({ workspace: { policyVersionId: POLICY_VERSION, policy: POLICY } }),
    );

    expect([header?.policyVersionId, header?.policyBundleHash, policyBundle]).toEqual([
      POLICY_VERSION,
      Buffer.from(POLICY.hash),
      Buffer.from(POLICY_BYTES),
    ]);
  });

  it.each([
    ["no stored bundle", null],
    ["empty bytes", { bytes: new Uint8Array(), hash: Uint8Array.from(sha256(new Uint8Array())) }],
    ["the wrong hash", { bytes: POLICY_BYTES, hash: new Uint8Array(32) }],
    ["a changed byte", { bytes: new Uint8Array([1, 2, 3, 5]), hash: POLICY.hash }],
    ["a short hash", { bytes: POLICY_BYTES, hash: POLICY.hash.slice(0, 31) }],
  ])("refuses an active version with missing or wrong bytes: %s", (_case, policy) => {
    const bundle = content({ workspace: { policyVersionId: POLICY_VERSION, policy } });

    expect(() => new ProtobufBundleEncoder().encode(bundle)).toThrow(
      "The active policy's stored bundle is missing or does not match its hash.",
    );
  });

  it("encodes an agent with its keys and grants", () => {
    const keyHash = new Uint8Array(32).fill(4);
    const agent = anAgent({
      status: "paused",
      maxCallsPerDay: 50,
      keys: [
        { keyHash, mode: "live", expiresAt: EXPIRES_AT },
        { keyHash, mode: "test", expiresAt: null },
      ],
      grants: [
        aSnapshotGrant({ toolScope: "listed", allowedToolNames: ["search"], maxOutputTokens: 9 }),
      ],
    });

    expect(decoded(content({ agents: [agent] })).agents).toEqual([
      {
        id: SNAPSHOT_AGENT_ID,
        name: "support-bot",
        environment: Environment.ENVIRONMENT_PRODUCTION,
        status: AgentStatus.AGENT_STATUS_PAUSED,
        dailyBudgetMicros: undefined,
        sessionBudgetMicros: undefined,
        maxIdenticalCalls: 3,
        loopWindowSeconds: 120,
        maxCallsPerMinute: 600,
        maxCallsPerDay: 50,
        keys: [
          {
            keyHash: Buffer.from(keyHash),
            mode: KeyMode.KEY_MODE_LIVE,
            expiresAt: { seconds: 1_798_761_600n, nanos: 500_000_000 },
          },
          { keyHash: Buffer.from(keyHash), mode: KeyMode.KEY_MODE_TEST, expiresAt: undefined },
        ],
        grants: [
          {
            upstreamId: SNAPSHOT_UPSTREAM_ID,
            toolScope: ToolScope.TOOL_SCOPE_LISTED,
            allowedToolNames: ["search"],
            allowedModels: [],
            maxOutputTokens: 9,
          },
        ],
      },
    ]);
  });

  it("keeps a budget of 0 apart from no budget", () => {
    const [none, zero] = decoded(
      content({
        agents: [
          anAgent({ dailyBudgetMicros: null, maxCallsPerDay: null }),
          anAgent({ dailyBudgetMicros: 0n, maxCallsPerDay: 0 }),
        ],
      }),
    ).agents;

    expect([none?.dailyBudgetMicros, none?.maxCallsPerDay]).toEqual([undefined, undefined]);
    expect([zero?.dailyBudgetMicros, zero?.maxCallsPerDay]).toEqual([0n, 0]);
  });

  it("encodes an MCP upstream with its sealed credential and tools", () => {
    const descriptionHash = new Uint8Array(32).fill(7);
    const schemaHash = new Uint8Array(32).fill(8);
    const tools = [
      aSnapshotTool({ status: "active", approved: { descriptionHash, schemaHash } }),
      aSnapshotTool({ name: "new-tool" }),
    ];

    expect(decoded(content({ upstreams: [anUpstream({ tools })] })).upstreams).toMatchObject([
      {
        id: SNAPSHOT_UPSTREAM_ID,
        name: "github-mcp",
        kind: UpstreamKind.UPSTREAM_KIND_MCP_REMOTE,
        provider: LlmProvider.LLM_PROVIDER_UNSPECIFIED,
        baseUrl: "https://mcp.example.com/v1",
        transport: Transport.TRANSPORT_STREAMABLE_HTTP,
        authType: AuthType.AUTH_TYPE_BEARER,
        authHeaderName: "",
        status: UpstreamStatus.UPSTREAM_STATUS_ACTIVE,
        credentialState: CredentialState.CREDENTIAL_STATE_SEALED,
        credential: {
          ciphertext: Buffer.from(SEALED.ciphertext),
          nonce: Buffer.from(SEALED.nonce),
          wrappedDek: Buffer.from(SEALED.wrappedDek),
          kekId: SEALED.kekId,
        },
        credentialVersion: 2,
        tools: [
          {
            name: "search",
            status: ToolStatus.TOOL_STATUS_ACTIVE,
            readsPrivate: true,
            readsUntrusted: true,
            sendsExternal: true,
            writesData: true,
            canReceivePii: false,
            approvedDescriptionHash: Buffer.from(descriptionHash),
            approvedSchemaHash: Buffer.from(schemaHash),
          },
          {
            name: "new-tool",
            status: ToolStatus.TOOL_STATUS_HELD,
            approvedDescriptionHash: Buffer.alloc(0),
            approvedSchemaHash: Buffer.alloc(0),
          },
        ],
      },
    ]);
  });

  it("encodes an LLM provider without a transport", () => {
    const upstream = anUpstream({ kind: "llm_provider", provider: "anthropic", transport: null });

    expect(decoded(content({ upstreams: [upstream] })).upstreams).toMatchObject([
      {
        kind: UpstreamKind.UPSTREAM_KIND_LLM_PROVIDER,
        provider: LlmProvider.LLM_PROVIDER_ANTHROPIC,
        transport: Transport.TRANSPORT_UNSPECIFIED,
      },
    ]);
  });

  it.each([
    [CredentialStates.NONE, CredentialState.CREDENTIAL_STATE_NONE],
    [CredentialStates.UNAVAILABLE, CredentialState.CREDENTIAL_STATE_UNAVAILABLE],
  ])("encodes the credential state %s without a credential", (credentialState, expected) => {
    const upstream = anUpstream({ credentialState, credential: null });

    expect(decoded(content({ upstreams: [upstream] })).upstreams).toMatchObject([
      { credentialState: expected, credential: undefined },
    ]);
  });

  describe("refuses a stored value the contract does not have", () => {
    const unknown: [string, IBundleContent][] = [
      ["workspace status", content({ workspace: { status: "x" } })],
      ["fail mode", content({ workspace: { failModeWriteTools: "x" } })],
      ["fail mode", content({ workspace: { failModeReadTools: "constructor" } })],
      ["agent status", content({ agents: [anAgent({ status: "archived" })] })],
      ["agent environment", content({ agents: [anAgent({ environment: "x" })] })],
      [
        "tool scope",
        content({ agents: [anAgent({ grants: [aSnapshotGrant({ toolScope: "" })] })] }),
      ],
      [
        "key mode",
        content({
          agents: [
            anAgent({ keys: [{ keyHash: new Uint8Array(32), mode: "x", expiresAt: null }] }),
          ],
        }),
      ],
      ["upstream kind", content({ upstreams: [anUpstream({ kind: "x" })] })],
      ["LLM provider", content({ upstreams: [anUpstream({ provider: "x" })] })],
      ["transport", content({ upstreams: [anUpstream({ transport: "x" })] })],
      ["auth type", content({ upstreams: [anUpstream({ authType: "x" })] })],
      ["upstream status", content({ upstreams: [anUpstream({ status: "x" })] })],
      [
        "tool status",
        content({ upstreams: [anUpstream({ tools: [aSnapshotTool({ status: "x" })] })] }),
      ],
    ];

    it.each(unknown)("%s", (field, bundle) => {
      expect(() => new ProtobufBundleEncoder().encode(bundle)).toThrow(`the stored ${field}.`);
    });
  });
});
