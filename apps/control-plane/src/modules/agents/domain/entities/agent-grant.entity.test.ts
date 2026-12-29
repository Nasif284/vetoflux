import { ErrorCodes, ErrorRules, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import {
  GrantableUpstreamKinds,
  type GrantableUpstreamKind,
} from "../enums/grantable-upstream-kind.enum.ts";
import { ToolScopes, type ToolScope } from "../enums/tool-scope.enum.ts";
import { AgentId } from "../value-objects/agent-id.value-object.ts";
import { UpstreamId } from "../value-objects/upstream-id.value-object.ts";
import { AgentGrant } from "./agent-grant.entity.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

const T0 = new Date("2026-12-08T10:00:00Z");
const ADA = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91");

interface ISetOptions {
  upstreamKind: GrantableUpstreamKind;
  toolScope: ToolScope;
  allowedToolNames: readonly string[];
  allowedModels: readonly string[];
  maxOutputTokens: number | null;
}

function setGrant(overrides: Partial<ISetOptions> = {}): AgentGrant {
  const options: ISetOptions = {
    upstreamKind: GrantableUpstreamKinds.MCP_REMOTE,
    toolScope: ToolScopes.ALL,
    allowedToolNames: [],
    allowedModels: [],
    maxOutputTokens: null,
    ...overrides,
  };
  return AgentGrant.set({
    id: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f97",
    workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    agentId: AgentId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f95"),
    upstreamId: UpstreamId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f98"),
    actor: ADA,
    now: T0,
    ...options,
  });
}

const LLM = GrantableUpstreamKinds.LLM_PROVIDER;
const MCP_LOCAL = GrantableUpstreamKinds.MCP_LOCAL;

const REFUSALS: ReadonlyArray<[string, Partial<ISetOptions>, string, string]> = [
  [
    "listed without names (MCP remote)",
    { toolScope: ToolScopes.LISTED, allowedToolNames: [] },
    "allowedToolNames",
    ErrorRules.REQUIRED,
  ],
  [
    "listed without names (MCP local)",
    { upstreamKind: MCP_LOCAL, toolScope: ToolScopes.LISTED },
    "allowedToolNames",
    ErrorRules.REQUIRED,
  ],
  [
    "all with names (MCP)",
    { toolScope: ToolScopes.ALL, allowedToolNames: ["read"] },
    "allowedToolNames",
    ErrorRules.NOT_ALLOWED,
  ],
  [
    "LLM with tool names",
    { upstreamKind: LLM, toolScope: ToolScopes.ALL, allowedToolNames: ["read"] },
    "allowedToolNames",
    ErrorRules.NOT_ALLOWED,
  ],
  [
    "LLM with listed scope",
    { upstreamKind: LLM, toolScope: ToolScopes.LISTED, allowedToolNames: ["read"] },
    "toolScope",
    ErrorRules.ONE_OF,
  ],
  [
    "MCP remote with models",
    { allowedModels: ["gpt-4o"] },
    "allowedModels",
    ErrorRules.NOT_ALLOWED,
  ],
  [
    "MCP local with models",
    { upstreamKind: MCP_LOCAL, allowedModels: ["gpt-4o"] },
    "allowedModels",
    ErrorRules.NOT_ALLOWED,
  ],
  [
    "MCP remote with max output tokens",
    { maxOutputTokens: 1000 },
    "maxOutputTokens",
    ErrorRules.NOT_ALLOWED,
  ],
  [
    "MCP local with max output tokens",
    { upstreamKind: MCP_LOCAL, maxOutputTokens: 1000 },
    "maxOutputTokens",
    ErrorRules.NOT_ALLOWED,
  ],
  [
    "non-empty allowedModels on an LLM upstream (Day 4)",
    { upstreamKind: LLM, allowedModels: ["gpt-4o"] },
    "allowedModels",
    ErrorRules.NOT_ALLOWED,
  ],
  [
    "LLM with max output tokens 0",
    { upstreamKind: LLM, maxOutputTokens: 0 },
    "maxOutputTokens",
    ErrorRules.RANGE,
  ],
  [
    "LLM with max output tokens 200001",
    { upstreamKind: LLM, maxOutputTokens: 200001 },
    "maxOutputTokens",
    ErrorRules.RANGE,
  ],
  [
    "LLM with fractional max output tokens",
    { upstreamKind: LLM, maxOutputTokens: 10.5 },
    "maxOutputTokens",
    ErrorRules.RANGE,
  ],
  [
    "LLM with NaN max output tokens",
    { upstreamKind: LLM, maxOutputTokens: Number.NaN },
    "maxOutputTokens",
    ErrorRules.RANGE,
  ],
  [
    "listed with a duplicate tool name",
    { toolScope: ToolScopes.LISTED, allowedToolNames: ["read", "read"] },
    "allowedToolNames",
    ErrorRules.NOT_ALLOWED,
  ],
  [
    "listed with a malformed tool name",
    { toolScope: ToolScopes.LISTED, allowedToolNames: ["bad name"] },
    "allowedToolNames",
    ErrorRules.PATTERN,
  ],
];

describe("AgentGrant.set", () => {
  it.each(REFUSALS)("refuses %s", (_label, overrides, field, rule) => {
    const error = thrown(() => setGrant(overrides));
    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field, rule }]);
  });

  it("AgentGrant.set refuses listed without names, all with names, LLM with tool names or listed scope, MCP with models or max tokens, and non-empty allowedModels in Day 4", () => {
    for (const [, overrides, field, rule] of REFUSALS) {
      const error = thrown(() => setGrant(overrides));
      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toEqual([{ field, rule }]);
    }
  });

  it("grants an MCP upstream with a listed set of tools", () => {
    const grant = setGrant({ toolScope: ToolScopes.LISTED, allowedToolNames: ["read", "write"] });
    expect(grant.toolScope).toBe(ToolScopes.LISTED);
    expect(grant.allowedToolNames.values).toEqual(["read", "write"]);
    expect(grant.allowedModels).toEqual([]);
    expect(grant.maxOutputTokens).toBeNull();
    expect(grant.createdBy?.equals(ADA)).toBe(true);
    expect(grant.createdAt).toEqual(T0);
    expect(grant.updatedAt).toEqual(T0);
  });

  it("grants a local MCP upstream with all tools", () => {
    const grant = setGrant({ upstreamKind: MCP_LOCAL });
    expect(grant.toolScope).toBe(ToolScopes.ALL);
    expect(grant.allowedToolNames.isEmpty()).toBe(true);
  });

  it("grants an MCP upstream with all tools and keeps the ids", () => {
    const grant = setGrant();
    expect(grant.toolScope).toBe(ToolScopes.ALL);
    expect(grant.allowedToolNames.isEmpty()).toBe(true);
    expect(grant.id).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f97");
    expect(grant.agentId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f95");
    expect(grant.upstreamId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f98");
  });

  it.each([
    ["no limit", null],
    ["1 token", 1],
    ["200000 tokens", 200000],
  ])("grants an LLM upstream with all models and %s", (_label, maxOutputTokens) => {
    const grant = setGrant({ upstreamKind: LLM, maxOutputTokens });
    expect(grant.toolScope).toBe(ToolScopes.ALL);
    expect(grant.allowedToolNames.isEmpty()).toBe(true);
    expect(grant.allowedModels).toEqual([]);
    expect(grant.maxOutputTokens).toBe(maxOutputTokens);
  });
});

describe("AgentGrant.restore", () => {
  it("rebuilds a grant from stored state", () => {
    const set = setGrant({ toolScope: ToolScopes.LISTED, allowedToolNames: ["read"] });
    const restored = AgentGrant.restore({
      id: set.id,
      workspaceId: set.workspaceId,
      agentId: set.agentId,
      upstreamId: set.upstreamId,
      toolScope: set.toolScope,
      allowedToolNames: set.allowedToolNames,
      allowedModels: set.allowedModels,
      maxOutputTokens: set.maxOutputTokens,
      createdBy: set.createdBy,
      createdAt: set.createdAt,
      updatedAt: set.updatedAt,
    });
    expect(restored.allowedToolNames.values).toEqual(["read"]);
  });
});
