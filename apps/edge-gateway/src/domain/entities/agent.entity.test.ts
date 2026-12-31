import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import {
  AGENT_ID,
  OTHER_UPSTREAM_ID,
  UPSTREAM_ID,
  aGrant,
  anAgent,
  anAgentKey,
  anAgentProps,
  fakeHash,
} from "../../../test/builders/workspace-config.builder.ts";
import { AgentStatuses } from "../enums/agent-status.enum.ts";
import { KeyModes } from "../enums/key-mode.enum.ts";
import { ToolScopes } from "../enums/tool-scope.enum.ts";
import { Agent } from "./agent.entity.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

describe("Agent", () => {
  it.each([
    ["0 bytes", 0],
    ["31 bytes", 31],
    ["33 bytes", 33],
  ])("refuses a key hash of %s", (_label, length) => {
    const error = thrown(() => anAgent({ keys: [anAgentKey({ hash: fakeHash(1, length) })] }));
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it("refuses an expiry that is not a valid date, which would otherwise never expire", () => {
    const error = thrown(() =>
      anAgent({ keys: [anAgentKey({ expiresAt: new Date("not a date") })] }),
    );
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it("refuses two grants for the same upstream", () => {
    const error = thrown(() =>
      anAgent({ grants: [aGrant(), aGrant({ toolScope: ToolScopes.LISTED })] }),
    );
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it("holds its id, name, environment, status and keys", () => {
    const expiresAt = new Date("2027-01-01T00:00:00.000Z");
    const agent = Agent.create(
      anAgentProps({
        environment: "development",
        keys: [anAgentKey({ mode: KeyModes.TEST, expiresAt })],
      }),
    );
    expect(agent.id).toBe(AGENT_ID);
    expect(agent.name).toBe("support-bot");
    expect(agent.environment).toBe("development");
    expect(agent.status).toBe(AgentStatuses.ACTIVE);
    expect(agent.keys).toHaveLength(1);
    expect(agent.keys[0]?.hash).toEqual(fakeHash(1));
    expect(agent.keys[0]?.mode).toBe(KeyModes.TEST);
    expect(agent.keys[0]?.expiresAt).toEqual(expiresAt);
  });

  it("is active only with the active status", () => {
    expect(anAgent().isActive()).toBe(true);
    expect(anAgent({ status: AgentStatuses.PAUSED }).isActive()).toBe(false);
  });

  it("finds the grant for an upstream", () => {
    const agent = anAgent({
      grants: [aGrant({ toolScope: ToolScopes.LISTED, allowedToolNames: ["search_issues"] })],
    });
    const grant = agent.grantFor(UPSTREAM_ID);
    expect(grant?.upstreamId).toBe(UPSTREAM_ID);
    expect(grant?.toolScope).toBe(ToolScopes.LISTED);
    expect([...(grant?.allowedToolNames ?? [])]).toEqual(["search_issues"]);
  });

  it("returns null for an upstream it has no grant for", () => {
    expect(anAgent().grantFor(OTHER_UPSTREAM_ID)).toBeNull();
    expect(anAgent({ grants: [] }).grantFor(UPSTREAM_ID)).toBeNull();
  });

  it("is not changed when the caller changes the hash bytes or the expiry date later", () => {
    const hash = fakeHash(1);
    const expiresAt = new Date("2027-01-01T00:00:00.000Z");
    const agent = anAgent({ keys: [anAgentKey({ hash, expiresAt })] });
    hash.fill(9);
    expiresAt.setUTCFullYear(2099);
    expect(agent.keys[0]?.hash).toEqual(fakeHash(1));
    expect(agent.keys[0]?.expiresAt).toEqual(new Date("2027-01-01T00:00:00.000Z"));
  });

  it("is not changed when the caller changes the arrays or their items later", () => {
    const key = anAgentKey();
    const allowedToolNames = ["search_issues"];
    const grant = aGrant({ toolScope: ToolScopes.LISTED, allowedToolNames });
    const keys = [key];
    const grants = [grant];
    const agent = anAgent({ keys, grants });

    keys.push(anAgentKey({ hash: fakeHash(8) }));
    grants.push(aGrant({ upstreamId: OTHER_UPSTREAM_ID }));
    allowedToolNames.push("delete_repo");

    expect(agent.keys).toHaveLength(1);
    expect(agent.grantFor(OTHER_UPSTREAM_ID)).toBeNull();
    expect([...(agent.grantFor(UPSTREAM_ID)?.allowedToolNames ?? [])]).toEqual(["search_issues"]);
  });
});
