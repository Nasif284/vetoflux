import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AuthTypes } from "../enums/auth-type.enum.ts";
import { LlmProviders } from "../enums/llm-provider.enum.ts";
import { UpstreamKinds } from "../enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../enums/upstream-status.enum.ts";
import { UpstreamTransports } from "../enums/upstream-transport.enum.ts";
import { AuthHeaderName } from "../value-objects/auth-header-name.value-object.ts";
import { UpstreamBaseUrl } from "../value-objects/upstream-base-url.value-object.ts";
import { UpstreamCredential } from "../value-objects/upstream-credential.value-object.ts";
import { UpstreamId } from "../value-objects/upstream-id.value-object.ts";
import { UpstreamName } from "../value-objects/upstream-name.value-object.ts";
import { Upstream } from "./upstream.entity.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const T1 = new Date("2026-12-09T11:00:00Z");
const CREATOR = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91");
const ACTOR = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f92");

type CreateInput = Parameters<typeof Upstream.create>[0];

function remoteInput(overrides: Partial<CreateInput> = {}): CreateInput {
  return {
    id: UpstreamId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99"),
    name: UpstreamName.create("github"),
    kind: UpstreamKinds.MCP_REMOTE,
    provider: null,
    baseUrl: UpstreamBaseUrl.create("https://mcp.example.com/v1"),
    transport: UpstreamTransports.STREAMABLE_HTTP,
    authType: AuthTypes.BEARER,
    authHeaderName: null,
    credential: UpstreamCredential.bearer("bearer-value"),
    createdBy: CREATOR,
    now: T0,
    ...overrides,
  };
}

function llmInput(overrides: Partial<CreateInput> = {}): CreateInput {
  return remoteInput({
    kind: UpstreamKinds.LLM_PROVIDER,
    provider: LlmProviders.OPENAI,
    transport: null,
    baseUrl: UpstreamBaseUrl.create("https://api.openai.com"),
    ...overrides,
  });
}

function localInput(overrides: Partial<CreateInput> = {}): CreateInput {
  return remoteInput({
    kind: UpstreamKinds.MCP_LOCAL,
    provider: null,
    baseUrl: null,
    transport: UpstreamTransports.STDIO,
    authType: AuthTypes.NONE,
    credential: null,
    ...overrides,
  });
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRefused(
  fn: () => unknown,
  code: string,
  detail?: { field: string; rule: string },
): void {
  const error = thrown(fn);
  expect(isDomainError(error)).toBe(true);
  if (!isDomainError(error)) return;
  expect(error.code).toBe(code);
  if (detail) expect(error.details).toEqual([detail]);
}

function expectSettingsInvalid(fn: () => unknown, field: string, rule: string): void {
  expectRefused(fn, ErrorCodes.VALIDATION_FAILED, { field, rule });
}

describe("Upstream.create", () => {
  it("Upstream.create refuses each invalid kind/provider/transport/baseUrl/authType combination", () => {
    const url = UpstreamBaseUrl.create("https://mcp.example.com/v1");
    const cases: [string, CreateInput, string, string][] = [
      ["llm without provider", llmInput({ provider: null }), "provider", ErrorRules.REQUIRED],
      [
        "llm with transport",
        llmInput({ transport: UpstreamTransports.SSE }),
        "transport",
        ErrorRules.NOT_ALLOWED,
      ],
      ["llm without baseUrl", llmInput({ baseUrl: null }), "baseUrl", ErrorRules.REQUIRED],
      ["remote without baseUrl", remoteInput({ baseUrl: null }), "baseUrl", ErrorRules.REQUIRED],
      [
        "remote without transport",
        remoteInput({ transport: null }),
        "transport",
        ErrorRules.REQUIRED,
      ],
      [
        "remote with stdio",
        remoteInput({ transport: UpstreamTransports.STDIO }),
        "transport",
        ErrorRules.ONE_OF,
      ],
      [
        "remote with provider",
        remoteInput({ provider: LlmProviders.GEMINI }),
        "provider",
        ErrorRules.NOT_ALLOWED,
      ],
      ["local with baseUrl", localInput({ baseUrl: url }), "baseUrl", ErrorRules.NOT_ALLOWED],
      [
        "local without transport",
        localInput({ transport: null }),
        "transport",
        ErrorRules.REQUIRED,
      ],
      [
        "local with sse",
        localInput({ transport: UpstreamTransports.SSE }),
        "transport",
        ErrorRules.ONE_OF,
      ],
      [
        "local with provider",
        localInput({ provider: LlmProviders.ANTHROPIC }),
        "provider",
        ErrorRules.NOT_ALLOWED,
      ],
      [
        "local with bearer auth",
        localInput({ authType: AuthTypes.BEARER, credential: UpstreamCredential.bearer("x") }),
        "authType",
        ErrorRules.ONE_OF,
      ],
      [
        "custom_header without a header name",
        remoteInput({
          authType: AuthTypes.CUSTOM_HEADER,
          authHeaderName: null,
          credential: UpstreamCredential.header("x"),
        }),
        "authHeaderName",
        ErrorRules.REQUIRED,
      ],
      [
        "bearer with a header name",
        remoteInput({ authHeaderName: AuthHeaderName.create("X-Api-Key") }),
        "authHeaderName",
        ErrorRules.NOT_ALLOWED,
      ],
      [
        "none with a header name",
        remoteInput({
          authType: AuthTypes.NONE,
          credential: null,
          authHeaderName: AuthHeaderName.create("X-Api-Key"),
        }),
        "authHeaderName",
        ErrorRules.NOT_ALLOWED,
      ],
      [
        "a credential of another auth type",
        remoteInput({ credential: UpstreamCredential.basic("alice", "pw") }),
        "authType",
        ErrorRules.ONE_OF,
      ],
    ];
    for (const [label, input, field, rule] of cases) {
      const error = thrown(() => Upstream.create(input));
      expect(isDomainError(error), label).toBe(true);
      if (!isDomainError(error)) continue;
      expect(error.code, label).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details, label).toEqual([{ field, rule }]);
    }
  });

  it("Upstream.create refuses a credential with auth none and requires one otherwise", () => {
    expectRefused(
      () =>
        Upstream.create(
          remoteInput({ authType: AuthTypes.NONE, credential: UpstreamCredential.bearer("x") }),
        ),
      ErrorCodes.VALIDATION_FAILED,
      { field: "credential", rule: ErrorRules.NOT_ALLOWED },
    );
    for (const authType of [AuthTypes.BEARER, AuthTypes.BASIC]) {
      expectRefused(
        () => Upstream.create(remoteInput({ authType, credential: null })),
        ErrorCodes.VALIDATION_FAILED,
        { field: "credential", rule: ErrorRules.REQUIRED },
      );
    }
    expectRefused(
      () =>
        Upstream.create(
          remoteInput({
            authType: AuthTypes.CUSTOM_HEADER,
            authHeaderName: AuthHeaderName.create("X-Api-Key"),
            credential: null,
          }),
        ),
      ErrorCodes.VALIDATION_FAILED,
      { field: "credential", rule: ErrorRules.REQUIRED },
    );
  });

  it("Upstream.create builds an active remote MCP upstream", () => {
    const upstream = Upstream.create(remoteInput());
    expect(upstream.id.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    expect(upstream.workspaceId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99");
    expect(upstream.name.value).toBe("github");
    expect(upstream.kind).toBe(UpstreamKinds.MCP_REMOTE);
    expect(upstream.provider).toBeNull();
    expect(upstream.baseUrl?.value).toBe("https://mcp.example.com/v1");
    expect(upstream.transport).toBe(UpstreamTransports.STREAMABLE_HTTP);
    expect(upstream.authType).toBe(AuthTypes.BEARER);
    expect(upstream.authHeaderName).toBeNull();
    expect(upstream.status).toBe(UpstreamStatuses.ACTIVE);
    expect(upstream.lastSyncedAt).toBeNull();
    expect(upstream.createdBy?.equals(CREATOR)).toBe(true);
    expect(upstream.updatedBy?.equals(CREATOR)).toBe(true);
    expect(upstream.createdAt.toISOString()).toBe(T0.toISOString());
    expect(upstream.updatedAt.toISOString()).toBe(T0.toISOString());
    expect(upstream.archivedAt).toBeNull();
    expect(upstream.version).toBe(1);
    expect(upstream.isArchived()).toBe(false);
  });

  it("Upstream.create builds an active LLM provider upstream", () => {
    const upstream = Upstream.create(llmInput());
    expect(upstream.kind).toBe(UpstreamKinds.LLM_PROVIDER);
    expect(upstream.provider).toBe(LlmProviders.OPENAI);
    expect(upstream.transport).toBeNull();
    expect(upstream.status).toBe(UpstreamStatuses.ACTIVE);
  });

  it("Upstream.create builds a local MCP upstream with no base URL and no auth", () => {
    const upstream = Upstream.create(localInput());
    expect(upstream.kind).toBe(UpstreamKinds.MCP_LOCAL);
    expect(upstream.baseUrl).toBeNull();
    expect(upstream.transport).toBe(UpstreamTransports.STDIO);
    expect(upstream.authType).toBe(AuthTypes.NONE);
  });

  it("Upstream.create accepts a custom header with its name and an upstream with auth none", () => {
    const header = Upstream.create(
      remoteInput({
        authType: AuthTypes.CUSTOM_HEADER,
        authHeaderName: AuthHeaderName.create("X-Api-Key"),
        credential: UpstreamCredential.header("x"),
      }),
    );
    expect(header.authHeaderName?.value).toBe("X-Api-Key");
    const open = Upstream.create(remoteInput({ authType: AuthTypes.NONE, credential: null }));
    expect(open.authType).toBe(AuthTypes.NONE);
  });

  it("Upstream.create does not keep a reference to the date it was given", () => {
    const now = new Date(T0);
    const upstream = Upstream.create(remoteInput({ now }));
    now.setFullYear(1999);
    expect(upstream.createdAt.toISOString()).toBe(T0.toISOString());
  });
});

function existing(): Upstream {
  return Upstream.create(remoteInput());
}

describe("Upstream.changeSettings", () => {
  it("Upstream.changeSettings requires a credential when the base URL origin changes", () => {
    const other = UpstreamBaseUrl.create("https://other.example.com/v1");
    const upstream = existing();
    expectRefused(
      () => upstream.changeSettings({ baseUrl: other }, 1, ACTOR, T1),
      ErrorCodes.VALIDATION_FAILED,
      { field: "credential", rule: ErrorRules.REQUIRED },
    );
    expect(upstream.baseUrl?.value).toBe("https://mcp.example.com/v1");
    expect(upstream.version).toBe(1);

    const rotated = existing();
    const result = rotated.changeSettings(
      { baseUrl: other, credential: UpstreamCredential.bearer("new-value") },
      1,
      ACTOR,
      T1,
    );
    expect(result.changedFields).toEqual(["baseUrl", "credential"]);
  });

  it.each([
    ["port", "https://mcp.example.com:8443/v1"],
    ["path", "https://mcp.example.com/tenant-b"],
  ])("Upstream.changeSettings requires a credential when only the %s changes", (_part, url) => {
    const upstream = existing();
    expectRefused(
      () => upstream.changeSettings({ baseUrl: UpstreamBaseUrl.create(url) }, 1, ACTOR, T1),
      ErrorCodes.VALIDATION_FAILED,
      { field: "credential", rule: ErrorRules.REQUIRED },
    );
  });

  it("Upstream.changeSettings needs no credential when the base URL is sent unchanged", () => {
    const baseUrl = UpstreamBaseUrl.create("https://mcp.example.com/v1");
    expect(existing().changeSettings({ baseUrl }, 1, ACTOR, T1).changedFields).toEqual([]);
  });

  it("Upstream.changeSettings refuses a stale version with VF_VERSION_CONFLICT and changes nothing", () => {
    const upstream = existing();
    expectRefused(
      () => upstream.changeSettings({ status: UpstreamStatuses.DISABLED }, 7, ACTOR, T1),
      ErrorCodes.VERSION_CONFLICT,
    );
    expect(upstream.status).toBe(UpstreamStatuses.ACTIVE);
    expect(upstream.version).toBe(1);
  });

  it("Upstream.changeSettings refuses an archived upstream before it checks the version", () => {
    const upstream = existing();
    upstream.archive(T1, 0, ACTOR);
    expectRefused(
      () => upstream.changeSettings({ status: UpstreamStatuses.DISABLED }, 999, ACTOR, T1),
      ErrorCodes.CONFLICT,
    );
  });

  it("Upstream.changeSettings refuses the status unreachable", () => {
    const upstream = existing();
    expectSettingsInvalid(
      () => upstream.changeSettings({ status: UpstreamStatuses.UNREACHABLE }, 1, ACTOR, T1),
      "status",
      ErrorRules.ONE_OF,
    );
    expect(upstream.status).toBe(UpstreamStatuses.ACTIVE);
  });

  it("Upstream.changeSettings keeps the kind rules after the patch", () => {
    expectSettingsInvalid(
      () => existing().changeSettings({ transport: UpstreamTransports.STDIO }, 1, ACTOR, T1),
      "transport",
      ErrorRules.ONE_OF,
    );
    expectSettingsInvalid(
      () => existing().changeSettings({ baseUrl: null }, 1, ACTOR, T1),
      "baseUrl",
      ErrorRules.REQUIRED,
    );
    expectSettingsInvalid(
      () => existing().changeSettings({ transport: null }, 1, ACTOR, T1),
      "transport",
      ErrorRules.REQUIRED,
    );
    expectSettingsInvalid(
      () =>
        Upstream.create(localInput()).changeSettings(
          { baseUrl: UpstreamBaseUrl.create("https://mcp.example.com") },
          1,
          ACTOR,
          T1,
        ),
      "baseUrl",
      ErrorRules.NOT_ALLOWED,
    );
    expectSettingsInvalid(
      () =>
        Upstream.create(llmInput()).changeSettings(
          { transport: UpstreamTransports.SSE },
          1,
          ACTOR,
          T1,
        ),
      "transport",
      ErrorRules.NOT_ALLOWED,
    );
  });

  it("Upstream.changeSettings refuses a credential when the auth type is none", () => {
    const open = Upstream.create(remoteInput({ authType: AuthTypes.NONE, credential: null }));
    expectRefused(
      () => open.changeSettings({ credential: UpstreamCredential.bearer("x") }, 1, ACTOR, T1),
      ErrorCodes.VALIDATION_FAILED,
      { field: "credential", rule: ErrorRules.NOT_ALLOWED },
    );
  });

  it("Upstream.changeSettings lets an upstream with auth none move to another origin", () => {
    const open = Upstream.create(remoteInput({ authType: AuthTypes.NONE, credential: null }));

    const result = open.changeSettings(
      { baseUrl: UpstreamBaseUrl.create("https://other.example.net/mcp") },
      1,
      ACTOR,
      T1,
    );

    expect(result.changedFields).toEqual(["baseUrl"]);
    expect(open.baseUrl?.value).toBe("https://other.example.net/mcp");
  });

  it("Upstream.changeSettings refuses a credential of another auth type", () => {
    expectSettingsInvalid(
      () =>
        existing().changeSettings(
          { credential: UpstreamCredential.basic("alice", "pw") },
          1,
          ACTOR,
          T1,
        ),
      "authType",
      ErrorRules.ONE_OF,
    );
  });

  it("Upstream.changeSettings lists the changed fields, bumps the version and records the actor", () => {
    const upstream = existing();
    const result = upstream.changeSettings(
      {
        status: UpstreamStatuses.DISABLED,
        transport: UpstreamTransports.SSE,
        baseUrl: UpstreamBaseUrl.create("https://mcp.example.com/v3"),
        credential: UpstreamCredential.bearer("another-value"),
      },
      1,
      ACTOR,
      T1,
    );
    expect(result.changedFields).toEqual(["baseUrl", "transport", "status", "credential"]);
    expect(upstream.status).toBe(UpstreamStatuses.DISABLED);
    expect(upstream.transport).toBe(UpstreamTransports.SSE);
    expect(upstream.baseUrl?.value).toBe("https://mcp.example.com/v3");
    expect(upstream.version).toBe(2);
    expect(upstream.updatedBy?.equals(ACTOR)).toBe(true);
    expect(upstream.updatedAt.toISOString()).toBe(T1.toISOString());
    expect(upstream.createdBy?.equals(CREATOR)).toBe(true);
  });

  it("Upstream.changeSettings counts a new credential as a change", () => {
    const upstream = existing();
    const result = upstream.changeSettings(
      { credential: UpstreamCredential.bearer("another-value") },
      1,
      ACTOR,
      T1,
    );
    expect(result.changedFields).toEqual(["credential"]);
    expect(upstream.version).toBe(2);
  });

  it("Upstream.changeSettings does not bump the version when nothing changed", () => {
    const upstream = existing();
    const result = upstream.changeSettings(
      {
        status: UpstreamStatuses.ACTIVE,
        transport: UpstreamTransports.STREAMABLE_HTTP,
        baseUrl: UpstreamBaseUrl.create("https://mcp.example.com/v1"),
      },
      1,
      ACTOR,
      T1,
    );
    expect(result.changedFields).toEqual([]);
    expect(upstream.version).toBe(1);
    expect(upstream.updatedBy?.equals(CREATOR)).toBe(true);
    expect(upstream.updatedAt.toISOString()).toBe(T0.toISOString());
  });

  it("Upstream.changeSettings with an empty patch changes nothing", () => {
    const upstream = existing();
    expect(upstream.changeSettings({}, 1, ACTOR, T1).changedFields).toEqual([]);
    expect(upstream.version).toBe(1);
  });
});

describe("Upstream.changeAuth", () => {
  it("Upstream.changeAuth refuses an archived upstream", () => {
    const upstream = existing();
    upstream.archive(T1, 0, ACTOR);
    expectRefused(() => {
      upstream.changeAuth(
        {
          authType: AuthTypes.BEARER,
          authHeaderName: null,
          credential: UpstreamCredential.bearer("x"),
        },
        ACTOR,
        T1,
      );
    }, ErrorCodes.CONFLICT);
  });

  it("Upstream.changeAuth refuses any auth but none on a local upstream", () => {
    expectSettingsInvalid(
      () => {
        Upstream.create(localInput()).changeAuth(
          {
            authType: AuthTypes.BEARER,
            authHeaderName: null,
            credential: UpstreamCredential.bearer("x"),
          },
          ACTOR,
          T1,
        );
      },
      "authType",
      ErrorRules.ONE_OF,
    );
  });

  it("Upstream.changeAuth applies the credential rules of create", () => {
    expectRefused(
      () => {
        existing().changeAuth(
          {
            authType: AuthTypes.NONE,
            authHeaderName: null,
            credential: UpstreamCredential.bearer("x"),
          },
          ACTOR,
          T1,
        );
      },
      ErrorCodes.VALIDATION_FAILED,
      { field: "credential", rule: ErrorRules.NOT_ALLOWED },
    );
    expectRefused(
      () => {
        existing().changeAuth(
          { authType: AuthTypes.BASIC, authHeaderName: null, credential: null },
          ACTOR,
          T1,
        );
      },
      ErrorCodes.VALIDATION_FAILED,
      { field: "credential", rule: ErrorRules.REQUIRED },
    );
    expectSettingsInvalid(
      () => {
        existing().changeAuth(
          {
            authType: AuthTypes.CUSTOM_HEADER,
            authHeaderName: null,
            credential: UpstreamCredential.header("x"),
          },
          ACTOR,
          T1,
        );
      },
      "authHeaderName",
      ErrorRules.REQUIRED,
    );
    expectSettingsInvalid(
      () => {
        existing().changeAuth(
          {
            authType: AuthTypes.BEARER,
            authHeaderName: null,
            credential: UpstreamCredential.basic("a", "b"),
          },
          ACTOR,
          T1,
        );
      },
      "authType",
      ErrorRules.ONE_OF,
    );
  });

  it("Upstream.changeAuth switches the auth type and bumps the version", () => {
    const upstream = existing();
    upstream.changeAuth(
      {
        authType: AuthTypes.CUSTOM_HEADER,
        authHeaderName: AuthHeaderName.create("X-Api-Key"),
        credential: UpstreamCredential.header("x"),
      },
      ACTOR,
      T1,
    );
    expect(upstream.authType).toBe(AuthTypes.CUSTOM_HEADER);
    expect(upstream.authHeaderName?.value).toBe("X-Api-Key");
    expect(upstream.version).toBe(2);
    expect(upstream.updatedBy?.equals(ACTOR)).toBe(true);
    expect(upstream.updatedAt.toISOString()).toBe(T1.toISOString());
  });

  it("Upstream.changeAuth to none clears the header name", () => {
    const upstream = Upstream.create(
      remoteInput({
        authType: AuthTypes.CUSTOM_HEADER,
        authHeaderName: AuthHeaderName.create("X-Api-Key"),
        credential: UpstreamCredential.header("x"),
      }),
    );
    upstream.changeAuth(
      { authType: AuthTypes.NONE, authHeaderName: null, credential: null },
      ACTOR,
      T1,
    );
    expect(upstream.authType).toBe(AuthTypes.NONE);
    expect(upstream.authHeaderName).toBeNull();
  });
});

describe("Upstream.archive", () => {
  it("Upstream.archive refuses with VF_IN_USE when grants exist, and refuses twice", () => {
    const upstream = existing();
    expectRefused(() => {
      upstream.archive(T1, 2, ACTOR);
    }, ErrorCodes.IN_USE);
    expect(upstream.isArchived()).toBe(false);
    expect(upstream.version).toBe(1);

    upstream.archive(T1, 0, ACTOR);
    expect(upstream.isArchived()).toBe(true);
    expectRefused(() => {
      upstream.archive(T1, 0, ACTOR);
    }, ErrorCodes.CONFLICT);
    expectRefused(() => {
      upstream.archive(T1, 3, ACTOR);
    }, ErrorCodes.CONFLICT);
  });

  it("Upstream.archive sets the archive date, the actor and bumps the version", () => {
    const upstream = existing();
    upstream.archive(T1, 0, ACTOR);
    expect(upstream.archivedAt?.toISOString()).toBe(T1.toISOString());
    expect(upstream.updatedAt.toISOString()).toBe(T1.toISOString());
    expect(upstream.updatedBy?.equals(ACTOR)).toBe(true);
    expect(upstream.version).toBe(2);
  });
});

describe("Upstream.restore", () => {
  it("Upstream.restore loads every stored field as given", () => {
    const base = Upstream.create(remoteInput());
    const restored = Upstream.restore({
      id: base.id,
      workspaceId: base.workspaceId,
      name: base.name,
      kind: base.kind,
      provider: base.provider,
      baseUrl: base.baseUrl,
      transport: base.transport,
      authType: base.authType,
      authHeaderName: base.authHeaderName,
      status: UpstreamStatuses.UNREACHABLE,
      lastSyncedAt: T1,
      createdBy: CREATOR,
      updatedBy: ACTOR,
      createdAt: T0,
      updatedAt: T1,
      archivedAt: T1,
      version: 9,
    });
    expect(restored.status).toBe(UpstreamStatuses.UNREACHABLE);
    expect(restored.lastSyncedAt?.toISOString()).toBe(T1.toISOString());
    expect(restored.updatedBy?.equals(ACTOR)).toBe(true);
    expect(restored.version).toBe(9);
    expect(restored.isArchived()).toBe(true);
  });
});
