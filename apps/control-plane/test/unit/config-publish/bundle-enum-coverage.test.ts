import { describe, expect, it } from "vitest";
import {
  bundleValues,
  type BundleField,
} from "../../../src/modules/config-publish/infrastructure/services/protobuf/bundle-values.ts";
import { AGENT_ENVIRONMENT_VALUES } from "../../../src/modules/agents/domain/enums/agent-environment.enum.ts";
import { AGENT_KEY_MODE_VALUES } from "../../../src/modules/agents/domain/enums/agent-key-mode.enum.ts";
import { AGENT_STATUS_VALUES } from "../../../src/modules/agents/domain/enums/agent-status.enum.ts";
import { TOOL_SCOPE_VALUES } from "../../../src/modules/agents/domain/enums/tool-scope.enum.ts";
import { AUTH_TYPE_VALUES } from "../../../src/modules/upstreams/domain/enums/auth-type.enum.ts";
import { LLM_PROVIDER_VALUES } from "../../../src/modules/upstreams/domain/enums/llm-provider.enum.ts";
import { TOOL_STATUS_VALUES } from "../../../src/modules/upstreams/domain/enums/tool-status.enum.ts";
import { UPSTREAM_KIND_VALUES } from "../../../src/modules/upstreams/domain/enums/upstream-kind.enum.ts";
import { UPSTREAM_STATUS_VALUES } from "../../../src/modules/upstreams/domain/enums/upstream-status.enum.ts";
import { UPSTREAM_TRANSPORT_VALUES } from "../../../src/modules/upstreams/domain/enums/upstream-transport.enum.ts";
import { FAIL_MODE_VALUES } from "../../../src/modules/workspaces/domain/enums/fail-mode.enum.ts";
import { WORKSPACE_STATUS_VALUES } from "../../../src/modules/workspaces/domain/enums/workspace-status.enum.ts";

const STORED_VALUES: Record<BundleField, readonly string[]> = {
  workspaceStatus: WORKSPACE_STATUS_VALUES,
  failMode: FAIL_MODE_VALUES,
  environment: AGENT_ENVIRONMENT_VALUES,
  agentStatus: AGENT_STATUS_VALUES,
  keyMode: AGENT_KEY_MODE_VALUES,
  toolScope: TOOL_SCOPE_VALUES,
  upstreamKind: UPSTREAM_KIND_VALUES,
  llmProvider: LLM_PROVIDER_VALUES,
  transport: UPSTREAM_TRANSPORT_VALUES,
  authType: AUTH_TYPE_VALUES,
  upstreamStatus: UPSTREAM_STATUS_VALUES,
  toolStatus: TOOL_STATUS_VALUES,
};

describe("the bundle's enum values", () => {
  it.each(Object.entries(STORED_VALUES))("cover every stored %s", (field, stored) => {
    const table = bundleValues[field as BundleField];

    expect([...table.keys()].sort()).toEqual([...stored].sort());
    expect(new Set(table.values()).size).toBe(stored.length);
    expect([...table.values()].every((value) => value > 0)).toBe(true);
  });
});
