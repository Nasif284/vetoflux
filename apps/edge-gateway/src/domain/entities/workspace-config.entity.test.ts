import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import {
  AGENT_ID,
  OTHER_AGENT_ID,
  OTHER_UPSTREAM_ID,
  UPSTREAM_ID,
  WORKSPACE_ID,
  aPolicyBundle,
  aWorkspaceConfig,
  anAgent,
  anUpstream,
} from "../../../test/builders/workspace-config.builder.ts";
import {
  WORKSPACE_STATUS_VALUES,
  WorkspaceStatuses,
  type WorkspaceStatus,
} from "../enums/workspace-status.enum.ts";
import { UpstreamName } from "../value-objects/upstream-name.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

describe("WorkspaceConfig", () => {
  it("refuses two agents with one id", () => {
    const error = thrown(() =>
      aWorkspaceConfig({ agents: [anAgent(), anAgent({ name: "billing-bot" })] }),
    );
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it("refuses two upstreams with one id", () => {
    const error = thrown(() =>
      aWorkspaceConfig({ upstreams: [anUpstream(), anUpstream({ name: "linear" })] }),
    );
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it("refuses two upstreams with one name", () => {
    const error = thrown(() =>
      aWorkspaceConfig({ upstreams: [anUpstream(), anUpstream({ id: OTHER_UPSTREAM_ID })] }),
    );
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it("holds its workspace, version, status and policy version", () => {
    const config = aWorkspaceConfig({ policyVersionId: "policy-1" });
    expect(config.workspaceId.value).toBe(WORKSPACE_ID);
    expect(config.version.value).toBe(7n);
    expect(config.status).toBe(WorkspaceStatuses.ACTIVE);
    expect(config.policyVersionId).toBe("policy-1");
  });

  it("has no policy bundle when none is given", () => {
    expect(aWorkspaceConfig().policyBundle).toBeNull();
  });

  it("keeps its own frozen copy of the policy bundle", () => {
    const input = aPolicyBundle();
    const config = aWorkspaceConfig({ policyBundle: input });
    input.bytes.fill(0);
    input.hash.fill(0);
    expect(config.policyBundle).toEqual(aPolicyBundle());
    expect(Object.isFrozen(config.policyBundle)).toBe(true);
  });

  it.each<[WorkspaceStatus, boolean]>(
    WORKSPACE_STATUS_VALUES.map((status) => [status, status === WorkspaceStatuses.ACTIVE]),
  )("with status %s, isActive() is %s", (status, active) => {
    expect(aWorkspaceConfig({ status }).isActive()).toBe(active);
  });

  it.each([
    ["null", null, false],
    ["an empty string", "", false],
    ["an id", "policy-1", true],
  ])("with policy version %s, hasPublishedPolicy() is %s", (_label, policyVersionId, published) => {
    expect(aWorkspaceConfig({ policyVersionId }).hasPublishedPolicy()).toBe(published);
  });

  it("finds an agent by id", () => {
    const config = aWorkspaceConfig({
      agents: [anAgent(), anAgent({ id: OTHER_AGENT_ID, name: "billing-bot" })],
    });
    expect(config.agentById(OTHER_AGENT_ID)?.name).toBe("billing-bot");
    expect(config.agentById(AGENT_ID)?.name).toBe("support-bot");
  });

  it.each(["99999999-9999-4999-8999-999999999999", "", "__proto__", "constructor"])(
    "returns null for the unknown agent id %j",
    (agentId) => {
      expect(aWorkspaceConfig().agentById(agentId)).toBeNull();
    },
  );

  it("finds an upstream by name", () => {
    const config = aWorkspaceConfig();
    expect(config.upstreamByName(UpstreamName.create("github"))?.id).toBe(UPSTREAM_ID);
  });

  it.each(["linear", "__proto__", "constructor"])(
    "returns null for the unknown upstream name %s",
    (name) => {
      expect(aWorkspaceConfig().upstreamByName(UpstreamName.create(name))).toBeNull();
    },
  );
});
