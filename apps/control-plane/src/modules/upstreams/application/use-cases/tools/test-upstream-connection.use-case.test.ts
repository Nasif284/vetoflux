import { DomainError, ErrorCodes, ErrorRules, type ErrorRule } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FakeConnectionRateLimiter } from "../../../../../../test/fakes/upstreams/services/fake-connection-rate-limiter.ts";
import { FakeConnectionSlots } from "../../../../../../test/fakes/upstreams/services/fake-connection-slots.ts";
import {
  SCRIPTED_DURATION_MS,
  ScriptedMcpClient,
} from "../../../../../../test/fakes/upstreams/services/scripted-mcp-client.ts";
import { jsonText } from "../../../../../../test/unit/json-text.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import {
  UPSTREAM_SYNC_FAILURE_VALUES,
  UpstreamSyncFailures,
} from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamTransports } from "../../../domain/enums/upstream-transport.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { ITestUpstreamConnectionInput } from "../../ports/use-cases/tools/test-upstream-connection.use-case.port.ts";
import { TestUpstreamConnectionUseCase } from "./test-upstream-connection.use-case.ts";

const RATE_LIMIT = 10;
const RETRY_AFTER_SECONDS = 17;
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f03");
const HOST = "mcp.example.com";
const BASE_URL = `https://${HOST}/v1`;
const HEADER_NAME = "x-api-key";
const SECRET = "sk-live-super-secret-1234";
const USERNAME = "svc-account-xyz";
const PASSWORD = "p4ssw0rd-very-private-9876";

function listed(name: string): Record<string, unknown> {
  return { name, description: "Does a thing", inputSchema: { type: "object" } };
}

function setup() {
  const rateLimiter = new FakeConnectionRateLimiter();
  rateLimiter.retryAfterSeconds = RETRY_AFTER_SECONDS;
  const client = new ScriptedMcpClient();
  const slots = new FakeConnectionSlots();
  const useCase = new TestUpstreamConnectionUseCase({ slots, rateLimiter, client });

  function input(
    overrides: Partial<ITestUpstreamConnectionInput> = {},
  ): ITestUpstreamConnectionInput {
    return {
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      kind: UpstreamKinds.MCP_REMOTE,
      baseUrl: BASE_URL,
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      credential: { secret: SECRET },
      ...overrides,
    };
  }

  return { slots, rateLimiter, client, useCase, input };
}

async function failureOf(work: Promise<unknown>): Promise<DomainError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof DomainError) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected the call to be rejected");
}

function expectNoLeak(value: unknown): void {
  const written = jsonText(value);
  for (const secret of [SECRET, USERNAME, PASSWORD, HOST]) {
    expect(written).not.toContain(secret);
  }
}

function errorParts(error: DomainError): unknown[] {
  return [error.message, error.details, error.stack, String(error.cause)];
}

describe("TestUpstreamConnection: invalid input", () => {
  const cases: [string, Partial<ITestUpstreamConnectionInput>, string, ErrorRule][] = [
    ["kind mcp_local", { kind: UpstreamKinds.MCP_LOCAL }, "kind", ErrorRules.ONE_OF],
    ["kind llm_provider", { kind: UpstreamKinds.LLM_PROVIDER }, "kind", ErrorRules.ONE_OF],
    [
      "a private base URL",
      { baseUrl: "https://169.254.169.254/latest" },
      "baseUrl",
      ErrorRules.PRIVATE_ADDRESS,
    ],
    ["an http base URL", { baseUrl: `http://${HOST}/v1` }, "baseUrl", ErrorRules.HTTPS_ONLY],
    ["transport stdio", { transport: UpstreamTransports.STDIO }, "transport", ErrorRules.ONE_OF],
    ["bearer without a credential", { credential: undefined }, "credential", ErrorRules.REQUIRED],
    [
      "auth none with a credential",
      { authType: AuthTypes.NONE },
      "credential",
      ErrorRules.NOT_ALLOWED,
    ],
    [
      "custom_header without a header name",
      { authType: AuthTypes.CUSTOM_HEADER },
      "authHeaderName",
      ErrorRules.REQUIRED,
    ],
    [
      "bearer with a header name",
      { authHeaderName: HEADER_NAME },
      "authHeaderName",
      ErrorRules.NOT_ALLOWED,
    ],
    [
      "basic with only a secret",
      { authType: AuthTypes.BASIC },
      "credential.username",
      ErrorRules.REQUIRED,
    ],
    [
      "a forbidden header name",
      { authType: AuthTypes.CUSTOM_HEADER, authHeaderName: "host" },
      "authHeaderName",
      ErrorRules.FORBIDDEN_HEADER,
    ],
    [
      "a header name with a line break",
      { authType: AuthTypes.CUSTOM_HEADER, authHeaderName: "x-api-key\r\nx-evil" },
      "authHeaderName",
      ErrorRules.PATTERN,
    ],
  ];

  it.each(cases)(
    "validates the body with the Add upstream rules before any call: %s",
    async (_label, overrides, field, rule) => {
      const { useCase, input, client, rateLimiter } = setup();

      const error = await failureOf(useCase.execute(input(overrides)));

      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toStrictEqual([{ field, rule }]);
      expect(client.calls).toStrictEqual([]);
      expect(rateLimiter.countOf(WORKSPACE_ID)).toBe(0);
      expectNoLeak(errorParts(error));
    },
  );
});

describe("TestUpstreamConnection: slots", () => {
  it("refuses at once when no slot is free, without counting or calling", async () => {
    const { slots, rateLimiter, client, useCase, input } = setup();
    slots.isFull = true;

    const error = await failureOf(useCase.execute(input()));

    expect(error.code).toBe(ErrorCodes.RATE_LIMITED);
    expect(error.retryAfterSeconds).toBeGreaterThan(0);
    expect(rateLimiter.countOf(WORKSPACE_ID)).toBe(0);
    expect(client.calls).toStrictEqual([]);
  });

  it("holds the caller's slot during the call and frees it after success and failure", async () => {
    const { slots, rateLimiter, client, useCase, input } = setup();
    client.willList([]);
    client.duringNextCall(() => {
      expect(slots.held).toStrictEqual([{ workspaceId: WORKSPACE_ID, userId: USER_ID }]);
      return Promise.resolve();
    });
    await useCase.execute(input());
    expect(slots.held).toStrictEqual([]);

    client.willFail(UpstreamSyncFailures.TIMEOUT);
    await failureOf(useCase.execute(input()));
    rateLimiter.failWith(new Error("limiter down"));
    await expect(useCase.execute(input())).rejects.toThrow("limiter down");
    expect(slots.held).toStrictEqual([]);
  });

  it("counts the call for the user as well as the workspace", async () => {
    const { rateLimiter, client, useCase, input } = setup();
    client.willList([]);

    await useCase.execute(input());

    expect(rateLimiter.callers).toStrictEqual([{ workspaceId: WORKSPACE_ID, userId: USER_ID }]);
  });
});

describe("TestUpstreamConnection: rate limit", () => {
  it("fails with VF_RATE_LIMITED after 10 calls in a minute", async () => {
    const { useCase, input, client } = setup();
    for (let call = 0; call < RATE_LIMIT; call += 1) {
      client.willList([]);
      await useCase.execute(input());
    }

    const error = await failureOf(useCase.execute(input()));

    expect(error.code).toBe(ErrorCodes.RATE_LIMITED);
    expect(error.retryAfterSeconds).toBe(RETRY_AFTER_SECONDS);
    expect(client.calls).toHaveLength(RATE_LIMIT);
  });

  it("shares the rate limit with sync", async () => {
    const { useCase, input, client, rateLimiter } = setup();
    for (let call = 0; call < RATE_LIMIT; call += 1) {
      await rateLimiter.hit({ workspaceId: WORKSPACE_ID, userId: USER_ID });
    }

    const error = await failureOf(useCase.execute(input()));

    expect(error.code).toBe(ErrorCodes.RATE_LIMITED);
    expect(client.calls).toStrictEqual([]);
  });

  it("does not count another workspace's calls", async () => {
    const { useCase, input, client, rateLimiter } = setup();
    for (let call = 0; call < RATE_LIMIT; call += 1) {
      await rateLimiter.hit({ workspaceId: OTHER_WORKSPACE_ID, userId: USER_ID });
    }
    client.willList([]);

    await useCase.execute(input());

    expect(client.calls).toHaveLength(1);
    expect(rateLimiter.countOf(WORKSPACE_ID)).toBe(1);
  });

  it("never calls the upstream when the rate limiter fails", async () => {
    const { useCase, input, client, rateLimiter } = setup();
    const failure = new Error("redis is down");
    rateLimiter.failWith(failure);

    await expect(useCase.execute(input())).rejects.toBe(failure);

    expect(client.calls).toStrictEqual([]);
  });
});

describe("TestUpstreamConnection: upstream failures", () => {
  it.each(UPSTREAM_SYNC_FAILURE_VALUES)(
    "answers a client failure of category %s with its error",
    async (category) => {
      const { useCase, input, client } = setup();
      client.willFail(category);

      const error = await failureOf(useCase.execute(input()));

      const expected = UpstreamsErrors.upstreamSyncFailed(category);
      expect(error.code).toBe(expected.code);
      expect(error.message).toBe(expected.message);
      expect(error.details).toStrictEqual(expected.details);
      expectNoLeak(errorParts(error));
    },
  );

  it("maps blocked_address to the same error message as unreachable", async () => {
    const { useCase, input, client } = setup();
    client.willFail(UpstreamSyncFailures.BLOCKED_ADDRESS);

    const error = await failureOf(useCase.execute(input()));

    const unreachable = UpstreamsErrors.upstreamUnreachable();
    expect(error.code).toBe(unreachable.code);
    expect(error.message).toBe(unreachable.message);
  });

  it.each([
    ["one listed tool is invalid", [listed("search"), { name: "broken" }]],
    ["two listed tools share a name", [listed("search"), listed("search")]],
  ])("fails with VF_UPSTREAM_INVALID_RESPONSE when %s", async (_label, tools) => {
    const { useCase, input, client } = setup();
    client.willList(tools);

    const error = await failureOf(useCase.execute(input()));

    expect(error.code).toBe(ErrorCodes.UPSTREAM_INVALID_RESPONSE);
    expectNoLeak(errorParts(error));
  });
});

describe("TestUpstreamConnection: success", () => {
  it("returns the tool count, duration and transport, without the URL or credential", async () => {
    const { useCase, input, client } = setup();
    client.willList([listed("search"), listed("create")]);

    const result = await useCase.execute(input({ transport: UpstreamTransports.SSE }));

    expect(result).toStrictEqual({
      toolCount: 2,
      durationMs: SCRIPTED_DURATION_MS,
      transport: UpstreamTransports.SSE,
    });
    expectNoLeak(result);
  });

  it.each([
    {
      authType: AuthTypes.BEARER,
      authHeaderName: undefined,
      credential: { secret: SECRET },
    },
    {
      authType: AuthTypes.CUSTOM_HEADER,
      authHeaderName: HEADER_NAME,
      credential: { secret: SECRET },
    },
    {
      authType: AuthTypes.BASIC,
      authHeaderName: undefined,
      credential: { username: USERNAME, password: PASSWORD },
    },
  ])("gives the client the target and the $authType credential", async (auth) => {
    const { useCase, input, client } = setup();
    client.willList([]);

    await useCase.execute(input(auth));

    expect(client.calls).toHaveLength(1);
    const call = client.calls[0];
    expect(call?.target.baseUrl.value).toBe(BASE_URL);
    expect(call?.target.transport).toBe(UpstreamTransports.STREAMABLE_HTTP);
    expect(call?.target.authHeaderName?.value ?? null).toBe(auth.authHeaderName ?? null);
    expect(call?.credential?.authType).toBe(auth.authType);
    expect({
      secret: call?.credential?.secret?.reveal(),
      username: call?.credential?.username?.reveal(),
      password: call?.credential?.password?.reveal(),
    }).toEqual(auth.credential);
  });

  it("gives the client no credential when the auth type is none", async () => {
    const { useCase, input, client } = setup();
    client.willList([]);

    const result = await useCase.execute(
      input({ authType: AuthTypes.NONE, credential: undefined }),
    );

    expect(result.toolCount).toBe(0);
    expect(client.calls[0]?.credential).toBeNull();
    expect(client.calls[0]?.target.authHeaderName).toBeNull();
  });
});
