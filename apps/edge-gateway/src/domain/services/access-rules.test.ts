import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import {
  AGENT_ID,
  OTHER_AGENT_ID,
  OTHER_UPSTREAM_ID,
  UPSTREAM_ID,
  aGrant,
  aLocalUpstream,
  aWorkspaceConfig,
  anAgent,
  anAgentKey,
  anLlmProvider,
  anUpstream,
  fakeHash,
} from "../../../test/builders/workspace-config.builder.ts";
import type { Upstream } from "../entities/upstream.entity.ts";
import { AgentStatuses } from "../enums/agent-status.enum.ts";
import { KeyModes } from "../enums/key-mode.enum.ts";
import { UpstreamStatuses } from "../enums/upstream-status.enum.ts";
import { WORKSPACE_STATUS_VALUES, WorkspaceStatuses } from "../enums/workspace-status.enum.ts";
import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";
import { UpstreamName } from "../value-objects/upstream-name.value-object.ts";
import { AccessRules } from "./access-rules.ts";

type AccessInput = Parameters<AccessRules["check"]>[0];

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

function shape(error: DomainError): Pick<DomainError, "code" | "message" | "details"> {
  return { code: error.code, message: error.message, details: error.details };
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

const NOW = new Date("2026-12-30T12:00:00.000Z");
const rules = new AccessRules({ sameBytes });

function anInput(overrides: Partial<AccessInput> = {}): AccessInput {
  return {
    config: aWorkspaceConfig(),
    agentId: AGENT_ID,
    keyHash: fakeHash(1),
    keyMode: KeyModes.LIVE,
    upstreamName: UpstreamName.create("github"),
    now: NOW,
    ...overrides,
  };
}

function expectKeyInvalid(overrides: Partial<AccessInput>): void {
  const error = thrown(() => rules.check(anInput(overrides)));
  expect(error.code).toBe(ErrorCodes.KEY_INVALID);
  expect(shape(error)).toEqual(shape(EdgeGatewayErrors.agentKeyInvalid()));
}

function expectNotGranted(overrides: Partial<AccessInput>): void {
  const error = thrown(() => rules.check(anInput(overrides)));
  expect(error.code).toBe(ErrorCodes.UPSTREAM_NOT_GRANTED);
  expect(shape(error)).toEqual(shape(EdgeGatewayErrors.upstreamNotGranted()));
}

function configWithUpstream(upstream: Upstream): AccessInput["config"] {
  return aWorkspaceConfig({ upstreams: [upstream] });
}

describe("AccessRules: key and agent", () => {
  it.each(WORKSPACE_STATUS_VALUES.filter((status) => status !== WorkspaceStatuses.ACTIVE))(
    "rejects every key of a workspace that is %s",
    (status) => {
      expectKeyInvalid({ config: aWorkspaceConfig({ status }) });
    },
  );

  it("rejects an agent that is not in the bundle", () => {
    expectKeyInvalid({ agentId: OTHER_AGENT_ID });
  });

  it.each([
    [KeyModes.LIVE, fakeHash(1)],
    [KeyModes.TEST, fakeHash(2)],
  ])("rejects every key of a paused agent (%s)", (keyMode, keyHash) => {
    const agent = anAgent({
      status: AgentStatuses.PAUSED,
      keys: [anAgentKey(), anAgentKey({ hash: fakeHash(2), mode: KeyModes.TEST })],
    });
    expectKeyInvalid({ config: aWorkspaceConfig({ agents: [agent] }), keyMode, keyHash });
  });

  it("rejects a key that keyidx has but the bundle does not", () => {
    expectKeyInvalid({ keyHash: fakeHash(7) });
  });

  it("rejects every key of an agent that has none left", () => {
    expectKeyInvalid({ config: aWorkspaceConfig({ agents: [anAgent({ keys: [] })] }) });
  });

  it("rejects the key of another agent of the same workspace", () => {
    const config = aWorkspaceConfig({
      agents: [
        anAgent(),
        anAgent({
          id: OTHER_AGENT_ID,
          name: "billing-bot",
          keys: [anAgentKey({ hash: fakeHash(2) })],
        }),
      ],
    });
    expectKeyInvalid({ config, keyHash: fakeHash(2) });
  });

  it.each([
    ["a live-prefixed key stored as test", KeyModes.LIVE, KeyModes.TEST],
    ["a test-prefixed key stored as live", KeyModes.TEST, KeyModes.LIVE],
  ])("rejects %s", (_label, keyMode, storedMode) => {
    const agent = anAgent({ keys: [anAgentKey({ mode: storedMode })] });
    expectKeyInvalid({ config: aWorkspaceConfig({ agents: [agent] }), keyMode });
  });

  it.each([
    ["at its expiry time", 0],
    ["1 ms after its expiry time", 1],
  ])("rejects a key %s without a new bundle", (_label, past) => {
    const agent = anAgent({ keys: [anAgentKey({ expiresAt: NOW })] });
    expectKeyInvalid({
      config: aWorkspaceConfig({ agents: [agent] }),
      now: new Date(NOW.getTime() + past),
    });
  });

  it("allows a key 1 ms before its expiry time", () => {
    const agent = anAgent({ keys: [anAgentKey({ expiresAt: NOW })] });
    const input = anInput({
      config: aWorkspaceConfig({ agents: [agent] }),
      now: new Date(NOW.getTime() - 1),
    });
    expect(rules.check(input).agent.id).toBe(AGENT_ID);
  });

  it("allows a test key that is stored as test", () => {
    const agent = anAgent({ keys: [anAgentKey({ mode: KeyModes.TEST })] });
    const input = anInput({
      config: aWorkspaceConfig({ agents: [agent] }),
      keyMode: KeyModes.TEST,
    });
    expect(rules.check(input).agent.id).toBe(AGENT_ID);
  });

  it("finds the presented key among several keys of the agent", () => {
    const agent = anAgent({
      keys: [anAgentKey({ hash: fakeHash(8), expiresAt: NOW }), anAgentKey()],
    });
    const input = anInput({ config: aWorkspaceConfig({ agents: [agent] }) });
    expect(rules.check(input).agent.id).toBe(AGENT_ID);
  });

  // Security: the injected function is the constant-time comparison; nothing else may match a hash.
  it("compares hashes only through the injected sameBytes", () => {
    const compared: [Uint8Array, Uint8Array][] = [];
    const neverSame = new AccessRules({
      sameBytes: (a, b) => {
        compared.push([a, b]);
        return false;
      },
    });
    const error = thrown(() => neverSame.check(anInput()));
    expect(shape(error)).toEqual(shape(EdgeGatewayErrors.agentKeyInvalid()));
    expect(compared).toContainEqual([fakeHash(1), fakeHash(1)]);
  });

  it.each<[string, Partial<AccessInput>]>([
    ["an unknown key", { keyHash: fakeHash(7) }],
    ["an unknown agent", { agentId: OTHER_AGENT_ID }],
    [
      "a suspended workspace",
      { config: aWorkspaceConfig({ status: WorkspaceStatuses.SUSPENDED }) },
    ],
    ["a key of the wrong mode", { keyMode: KeyModes.TEST }],
  ])("answers the key problem first for %s with an unknown upstream", (_label, overrides) => {
    expectKeyInvalid({ ...overrides, upstreamName: UpstreamName.create("nowhere") });
  });
});

describe("AccessRules: upstream and grant", () => {
  it("answers the same for an unknown upstream and one that is not granted", () => {
    const config = aWorkspaceConfig({
      upstreams: [anUpstream(), anUpstream({ id: OTHER_UPSTREAM_ID, name: "linear" })],
    });
    expectNotGranted({ config, upstreamName: UpstreamName.create("linear") });
    expectNotGranted({ config, upstreamName: UpstreamName.create("nowhere") });
  });

  it("answers a malformed name like an unknown one, but only after the key is checked", () => {
    expectNotGranted({ upstreamName: null });
    expectKeyInvalid({ upstreamName: null, keyHash: fakeHash(7) });
  });

  it("refuses an upstream when the agent has no grants", () => {
    expectNotGranted({ config: aWorkspaceConfig({ agents: [anAgent({ grants: [] })] }) });
  });

  it("does not use the grant of another agent", () => {
    const config = aWorkspaceConfig({
      agents: [
        anAgent({ grants: [] }),
        anAgent({
          id: OTHER_AGENT_ID,
          name: "billing-bot",
          keys: [anAgentKey({ hash: fakeHash(2) })],
          grants: [aGrant()],
        }),
      ],
    });
    expectNotGranted({ config });
  });

  it("refuses a granted LLM provider", () => {
    expectNotGranted({ config: configWithUpstream(anLlmProvider()) });
  });

  it("refuses a granted local MCP server", () => {
    expectNotGranted({ config: configWithUpstream(aLocalUpstream()) });
  });

  it("returns the agent, its grant and the upstream", () => {
    const result = rules.check(anInput());
    expect(result.agent.id).toBe(AGENT_ID);
    expect(result.grant.upstreamId).toBe(UPSTREAM_ID);
    expect(result.upstream.id).toBe(UPSTREAM_ID);
  });

  // These two are answered later as JSON-RPC errors, not as an access refusal.
  it.each([UpstreamStatuses.DISABLED, UpstreamStatuses.UNREACHABLE])(
    "lets a granted upstream that is %s pass",
    (status) => {
      const input = anInput({ config: configWithUpstream(anUpstream({ status })) });
      expect(rules.check(input).upstream.status).toBe(status);
    },
  );
});
