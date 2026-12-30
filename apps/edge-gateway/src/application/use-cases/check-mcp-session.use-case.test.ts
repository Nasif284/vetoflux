import { ErrorCodes } from "@vetoflux/errors";
import { beforeEach, describe, expect, it } from "vitest";
import {
  anAccess,
  OTHER_AGENT_ID,
  OTHER_UPSTREAM_ID,
  WORKSPACE_ID,
} from "../../../test/builders/workspace-config.builder.ts";
import { FakeSessionToken } from "../../../test/fakes/services/fake-session-token.ts";
import { ProtocolVersions } from "../../domain/enums/protocol-version.enum.ts";
import type { ISessionOwner } from "../ports/services/session-token.port.ts";
import { CheckMcpSessionUseCase } from "./check-mcp-session.use-case.ts";

const SESSION = { upstreamSessionId: "u-1", protocolVersion: ProtocolVersions.V2025_06_18 };
const access = anAccess();
const OWNER: ISessionOwner = {
  workspaceId: WORKSPACE_ID,
  agentId: access.agent.id,
  upstreamId: access.upstream.id,
  baseUrl: "https://mcp.example.test/mcp",
};
const failure = (code: string) => expect.objectContaining({ code }) as Error;

let sessionToken: FakeSessionToken;

beforeEach(() => {
  sessionToken = new FakeSessionToken();
});

function check(token: string | null): void {
  new CheckMcpSessionUseCase({ sessionToken }).execute({ access, sessionToken: token });
}

describe("CheckMcpSessionUseCase", () => {
  it("refuses a request without a session token", () => {
    expect(() => {
      check(null);
    }).toThrow(failure(ErrorCodes.VALIDATION_FAILED));
  });

  it.each(["", "made-up-token"])("answers not found for the token %j", (token) => {
    expect(() => {
      check(token);
    }).toThrow(failure(ErrorCodes.NOT_FOUND));
  });

  it.each([
    ["workspace", { workspaceId: "11111111-1111-4111-8111-222222222222" }],
    ["agent", { agentId: OTHER_AGENT_ID }],
    ["upstream", { upstreamId: OTHER_UPSTREAM_ID }],
    ["base URL", { baseUrl: "https://old.example.test/mcp" }],
  ])("answers not found for a token of another %s", (_case, other) => {
    const token = sessionToken.seal(SESSION, { ...OWNER, ...other });

    expect(() => {
      check(token);
    }).toThrow(failure(ErrorCodes.NOT_FOUND));
  });

  it("accepts the token of this agent and upstream", () => {
    const token = sessionToken.seal(SESSION, OWNER);

    expect(() => {
      check(token);
    }).not.toThrow();
  });
});
