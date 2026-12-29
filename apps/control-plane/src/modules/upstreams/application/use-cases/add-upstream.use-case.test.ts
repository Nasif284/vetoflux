import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryUpstreamsStore } from "../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { InMemoryUpstreamsTransaction } from "../../../../../test/fakes/upstreams/services/in-memory-upstreams-transaction.ts";
import {
  RECORDING_KEK_ID,
  RecordingCredentialSealer,
} from "../../../../../test/fakes/upstreams/services/recording-credential-sealer.ts";
import { recordCalls } from "../../../../../test/fakes/shared/services/call-recorder.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { jsonText } from "../../../../../test/unit/json-text.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AuthTypes } from "../../domain/enums/auth-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { LlmProviders } from "../../domain/enums/llm-provider.enum.ts";
import { UpstreamKinds } from "../../domain/enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../../domain/enums/upstream-status.enum.ts";
import { UpstreamTransports } from "../../domain/enums/upstream-transport.enum.ts";
import { CredentialBinding } from "../../domain/value-objects/credential-binding.value-object.ts";
import { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import type { ICredentialSealer } from "../ports/services/credential-sealer.port.ts";
import type { IUpstreamsTransaction } from "../ports/services/upstreams-transaction.port.ts";
import type { IAddUpstreamInput } from "../ports/use-cases/add-upstream.use-case.port.ts";
import { AddUpstreamUseCase } from "./add-upstream.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const IP = "198.51.100.9";
const NAME = "github-mcp";
const BASE_URL = "https://mcp.example.com/v1";
const HEADER_NAME = "x-api-key";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const LONG_SECRET = "sk-live-super-secret-1234";
const SHORT_SECRET = "short-secret";
const BASIC_USERNAME = "svc-account-xyz";
const BASIC_PASSWORD = "p4ssw0rd-very-private-9876";

function setup() {
  const store = new InMemoryUpstreamsStore();
  const transaction = new InMemoryUpstreamsTransaction(store);
  const sealer = new RecordingCredentialSealer();
  sealer.watchTransaction(() => transaction.isOpen);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const addUpstream = new AddUpstreamUseCase({ transaction, sealer, ids, clock });

  function input(overrides: Partial<IAddUpstreamInput> = {}): IAddUpstreamInput {
    return {
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      name: NAME,
      kind: UpstreamKinds.MCP_REMOTE,
      baseUrl: BASE_URL,
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      credential: { secret: LONG_SECRET },
      ...overrides,
    };
  }

  function loggedUseCase(log: string[]): AddUpstreamUseCase {
    const loggedTransaction: IUpstreamsTransaction = {
      asWorkspace: (scope, work) => {
        log.push("transaction.asWorkspace");
        return transaction.asWorkspace(scope, work);
      },
    };
    const loggedSealer: ICredentialSealer = recordCalls(sealer, "sealer", log);
    return new AddUpstreamUseCase({
      transaction: loggedTransaction,
      sealer: loggedSealer,
      ids,
      clock,
    });
  }

  return { store, transaction, sealer, ids, addUpstream, input, loggedUseCase };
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

describe("AddUpstream: invalid input is refused before any I/O", () => {
  async function expectRefusedBeforeIo(
    overrides: Partial<IAddUpstreamInput>,
    field: string,
    rule: string,
  ): Promise<void> {
    const { addUpstream, input, sealer, transaction, store } = setup();

    const error = await failureOf(addUpstream.execute(input(overrides)));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toStrictEqual([{ field, rule }]);
    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(transaction.workspacesSeen).toStrictEqual([]);
    expect(store.isEmpty()).toBe(true);
  }

  it("refuses a name that is not lower-case", async () => {
    await expectRefusedBeforeIo({ name: "GitHub MCP" }, "name", ErrorRules.PATTERN);
  });

  it("refuses an http base URL", async () => {
    await expectRefusedBeforeIo(
      { baseUrl: "http://mcp.example.com/v1" },
      "baseUrl",
      ErrorRules.HTTPS_ONLY,
    );
  });

  it("refuses a base URL that points at a private address", async () => {
    await expectRefusedBeforeIo(
      { baseUrl: "https://169.254.169.254/latest" },
      "baseUrl",
      ErrorRules.PRIVATE_ADDRESS,
    );
  });

  it("refuses a forbidden auth header name", async () => {
    await expectRefusedBeforeIo(
      { authType: AuthTypes.CUSTOM_HEADER, authHeaderName: "host" },
      "authHeaderName",
      ErrorRules.FORBIDDEN_HEADER,
    );
  });

  it("refuses custom_header auth without a header name", async () => {
    await expectRefusedBeforeIo(
      { authType: AuthTypes.CUSTOM_HEADER, credential: { secret: LONG_SECRET } },
      "authHeaderName",
      ErrorRules.REQUIRED,
    );
  });

  it("refuses an llm_provider without a provider", async () => {
    await expectRefusedBeforeIo(
      { kind: UpstreamKinds.LLM_PROVIDER, transport: undefined },
      "provider",
      ErrorRules.REQUIRED,
    );
  });

  it("refuses mcp_local with a remote transport", async () => {
    await expectRefusedBeforeIo(
      {
        kind: UpstreamKinds.MCP_LOCAL,
        baseUrl: undefined,
        transport: UpstreamTransports.SSE,
        authType: AuthTypes.NONE,
        credential: undefined,
      },
      "transport",
      ErrorRules.ONE_OF,
    );
  });

  it("refuses mcp_local with an auth type other than none", async () => {
    await expectRefusedBeforeIo(
      {
        kind: UpstreamKinds.MCP_LOCAL,
        baseUrl: undefined,
        transport: UpstreamTransports.STDIO,
      },
      "authType",
      ErrorRules.ONE_OF,
    );
  });

  it("refuses a missing credential when the auth type needs one", async () => {
    await expectRefusedBeforeIo({ credential: undefined }, "credential", ErrorRules.REQUIRED);
  });

  it("refuses a credential when the auth type is none", async () => {
    await expectRefusedBeforeIo(
      { authType: AuthTypes.NONE, credential: { secret: LONG_SECRET } },
      "credential",
      ErrorRules.NOT_ALLOWED,
    );
  });

  it("refuses a bearer credential that has no secret", async () => {
    await expectRefusedBeforeIo(
      { credential: { username: BASIC_USERNAME } },
      "credential.secret",
      ErrorRules.REQUIRED,
    );
  });

  it("refuses a bearer credential that also carries a username", async () => {
    await expectRefusedBeforeIo(
      { credential: { secret: LONG_SECRET, username: BASIC_USERNAME } },
      "credential.username",
      ErrorRules.NOT_ALLOWED,
    );
  });

  it("refuses a basic credential without a password", async () => {
    await expectRefusedBeforeIo(
      { authType: AuthTypes.BASIC, credential: { username: BASIC_USERNAME } },
      "credential.password",
      ErrorRules.REQUIRED,
    );
  });

  it("refuses a basic credential with a secret field", async () => {
    await expectRefusedBeforeIo(
      {
        authType: AuthTypes.BASIC,
        credential: { username: BASIC_USERNAME, password: BASIC_PASSWORD, secret: LONG_SECRET },
      },
      "credential.secret",
      ErrorRules.NOT_ALLOWED,
    );
  });

  it("refuses a secret with a line break and never echoes it", async () => {
    const { addUpstream, input, sealer, store } = setup();
    const bad = "sk-live-abcdef\r\nX-Injected: 1";

    const error = await failureOf(addUpstream.execute(input({ credential: { secret: bad } })));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toStrictEqual([
      { field: "credential.secret", rule: ErrorRules.PRINTABLE_ASCII },
    ]);
    expect(JSON.stringify(error)).not.toContain("Injected");
    expect(error.message).not.toContain("Injected");
    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(store.isEmpty()).toBe(true);
  });
});

describe("AddUpstream: failures while storing", () => {
  it("writes nothing when sealing fails", async () => {
    const { addUpstream, input, sealer, transaction, store } = setup();
    sealer.failNextSeals();

    const error = await failureOf(addUpstream.execute(input()));

    expect(error.code).toBe(ErrorCodes.INTERNAL);
    expect(transaction.workspacesSeen).toStrictEqual([]);
    expect(store.isEmpty()).toBe(true);
  });

  it("answers VF_CONFLICT for a taken name and rolls back the credential and the event", async () => {
    const { addUpstream, input, store } = setup();
    await addUpstream.execute(input());
    const before = store.snapshot();

    const publicationsBefore = store.publications.length;
    const error = await failureOf(addUpstream.execute(input()));

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(store.upstreams.size).toBe(before.upstreams.size);
    expect(store.credentials).toStrictEqual(before.credentials);
    expect(store.configChanges).toStrictEqual(before.configChanges);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("rolls back the upstream and the credential when recording the event fails", async () => {
    const { addUpstream, input, transaction, store } = setup();
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(addUpstream.execute(input())).rejects.toThrow("outbox down");

    expect(store.isEmpty()).toBe(true);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });

  it("rolls back the upstream when inserting the credential fails", async () => {
    const { addUpstream, input, transaction, store } = setup();
    transaction.repositories.credentials.failWith(new Error("credential insert failed"));

    await expect(addUpstream.execute(input())).rejects.toThrow("credential insert failed");

    expect(store.isEmpty()).toBe(true);
  });
});

describe("AddUpstream: sealing the credential", () => {
  it("seals before opening the transaction and binds version 1, the new upstream id and the workspace", async () => {
    const { addUpstream, input, sealer, ids } = setup();

    await addUpstream.execute(input());

    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([false]);
    expect(sealer.bindings).toHaveLength(1);
    const expected = CredentialBinding.create({
      workspaceId: WORKSPACE_ID,
      upstreamId: UpstreamId.create(ids.issued[0] ?? ""),
      version: 1,
    });
    expect(sealer.bindings[0]?.associatedData()).toBe(expected.associatedData());
  });

  it("calls the sealer before the transaction is requested", async () => {
    const { loggedUseCase, input } = setup();
    const log: string[] = [];

    await loggedUseCase(log).execute(input());

    expect(log.indexOf("sealer.seal")).toBeGreaterThanOrEqual(0);
    expect(log.indexOf("sealer.seal")).toBeLessThan(log.indexOf("transaction.asWorkspace"));
  });

  it("binds the credential to the id of the upstream that is stored", async () => {
    const { addUpstream, input, sealer, store } = setup();

    const result = await addUpstream.execute(input());

    expect(sealer.bindings[0]?.upstreamId.value).toBe(result.id);
    expect([...store.upstreams.keys()]).toStrictEqual([result.id]);
  });

  it("passes only sealed bytes to the repository (the plaintext never reaches it)", async () => {
    const { addUpstream, input, store } = setup();

    await addUpstream.execute(input());

    const stored = store.credentials[0];
    expect(store.credentials).toHaveLength(1);
    expect(stored?.sealed.ciphertext).toStrictEqual(new Uint8Array(32).fill(1));
    expect(stored?.sealed.nonce).toStrictEqual(new Uint8Array(12).fill(1));
    expect(stored?.sealed.wrappedDek).toStrictEqual(new Uint8Array(60).fill(1));
    expect(stored?.sealed.kekId).toBe(RECORDING_KEK_ID);
    const everything = jsonText([
      [...store.upstreams.values()],
      store.credentials,
      store.configChanges,
    ]);
    expect(everything).not.toContain(LONG_SECRET);
  });

  it("never lets a basic username or password reach the stored rows", async () => {
    const { addUpstream, input, store } = setup();

    await addUpstream.execute(
      input({
        authType: AuthTypes.BASIC,
        credential: { username: BASIC_USERNAME, password: BASIC_PASSWORD },
      }),
    );

    const everything = jsonText([
      [...store.upstreams.values()],
      store.credentials,
      store.configChanges,
    ]);
    expect(store.credentials).toHaveLength(1);
    expect(everything).not.toContain(BASIC_PASSWORD);
    expect(everything).not.toContain(BASIC_USERNAME);
  });

  it("stores version 1 as the current version with the sealer's kek id and a 4 character hint", async () => {
    const { addUpstream, input, store } = setup();

    await addUpstream.execute(input());

    const stored = store.credentials[0];
    expect(stored?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(stored?.metadata.version).toBe(1);
    expect(stored?.metadata.isCurrent).toBe(true);
    expect(stored?.metadata.kekId).toBe(RECORDING_KEK_ID);
    expect(stored?.metadata.hint).toBe(LONG_SECRET.slice(-4));
    expect(stored?.metadata.createdAt).toStrictEqual(T0);
  });

  it("stores an empty hint for a short secret", async () => {
    const { addUpstream, input, store } = setup();

    const result = await addUpstream.execute(input({ credential: { secret: SHORT_SECRET } }));

    expect(store.credentials[0]?.metadata.hint).toBe("");
    expect(result.credentialHint).toBe("");
  });

  it("takes the hint of a basic credential from the password", async () => {
    const { addUpstream, input } = setup();

    const result = await addUpstream.execute(
      input({
        authType: AuthTypes.BASIC,
        credential: { username: BASIC_USERNAME, password: BASIC_PASSWORD },
      }),
    );

    expect(result.credentialHint).toBe(BASIC_PASSWORD.slice(-4));
  });

  it("seals a custom_header secret and keeps the header name", async () => {
    const { addUpstream, input, sealer } = setup();

    const result = await addUpstream.execute(
      input({
        authType: AuthTypes.CUSTOM_HEADER,
        authHeaderName: HEADER_NAME,
        credential: { secret: LONG_SECRET },
      }),
    );

    expect(sealer.bindings).toHaveLength(1);
    expect(result.authType).toBe(AuthTypes.CUSTOM_HEADER);
    expect(result.authHeaderName).toBe(HEADER_NAME);
  });
});

describe("AddUpstream: auth type none", () => {
  it("stores no credential and answers null credential fields", async () => {
    const { addUpstream, input, sealer, store } = setup();

    const result = await addUpstream.execute(
      input({
        kind: UpstreamKinds.MCP_LOCAL,
        baseUrl: undefined,
        transport: UpstreamTransports.STDIO,
        authType: AuthTypes.NONE,
        credential: undefined,
      }),
    );

    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(store.credentials).toStrictEqual([]);
    expect(store.upstreams.size).toBe(1);
    expect(result.credentialVersion).toBeNull();
    expect(result.credentialHint).toBeNull();
    expect(result.baseUrl).toBeNull();
    expect(result.transport).toBe(UpstreamTransports.STDIO);
  });
});

describe("AddUpstream: success", () => {
  it("runs one transaction scoped to the workspace and the acting user", async () => {
    const { addUpstream, input, transaction } = setup();

    await addUpstream.execute(input());

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
  });

  it("records upstream.created with the actor and without the base URL or credential", async () => {
    const { addUpstream, input, store } = setup();

    const result = await addUpstream.execute(input());

    expect(store.configChanges).toHaveLength(1);
    const change = store.configChanges[0];
    expect(change?.eventType).toBe(ConfigChangeEventTypes.UPSTREAM_CREATED);
    expect(change?.entityType).toBe(ConfigChangeEntityTypes.UPSTREAM);
    expect(change?.entityId).toBe(result.id);
    expect(change?.entityNameAtEvent).toBe(NAME);
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.actorUserId?.value).toBe(USER_ID.value);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toStrictEqual([]);
    expect(change?.occurredAt).toStrictEqual(T0);
    expect(change?.summary).not.toContain(BASE_URL);
    expect(change?.summary).not.toContain("mcp.example.com");
    expect(change?.summary).not.toContain(LONG_SECRET);
  });

  it("answers the upstream summary for an mcp_remote bearer upstream", async () => {
    const { addUpstream, input, ids } = setup();

    const result = await addUpstream.execute(input());

    expect(result).toStrictEqual({
      id: ids.issued[0],
      name: NAME,
      kind: UpstreamKinds.MCP_REMOTE,
      provider: null,
      baseUrl: BASE_URL,
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      authHeaderName: null,
      status: UpstreamStatuses.ACTIVE,
      lastSyncedAt: null,
      credentialVersion: 1,
      credentialHint: LONG_SECRET.slice(-4),
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
  });

  it("answers the upstream summary for an llm_provider upstream", async () => {
    const { addUpstream, input } = setup();

    const result = await addUpstream.execute(
      input({
        kind: UpstreamKinds.LLM_PROVIDER,
        provider: LlmProviders.ANTHROPIC,
        baseUrl: "https://api.anthropic.com",
        transport: undefined,
        name: "claude",
      }),
    );

    expect(result.kind).toBe(UpstreamKinds.LLM_PROVIDER);
    expect(result.provider).toBe(LlmProviders.ANTHROPIC);
    expect(result.transport).toBeNull();
    expect(result.credentialVersion).toBe(1);
  });

  it("never puts the credential in the result", async () => {
    const { addUpstream, input } = setup();

    const bearer = await addUpstream.execute(input());
    const basic = await addUpstream.execute(
      input({
        name: "basic-one",
        authType: AuthTypes.BASIC,
        credential: { username: BASIC_USERNAME, password: BASIC_PASSWORD },
      }),
    );

    const text = JSON.stringify([bearer, basic]);
    expect(text).not.toContain(LONG_SECRET);
    expect(text).not.toContain(BASIC_PASSWORD);
    expect(text).not.toContain(BASIC_USERNAME);
  });

  it("stores the upstream with the clock's time, the acting user and version 1", async () => {
    const { addUpstream, input, store } = setup();

    const result = await addUpstream.execute(input());

    const stored = store.upstreams.get(result.id);
    expect(stored?.createdAt).toStrictEqual(T0);
    expect(stored?.createdBy?.value).toBe(USER_ID.value);
    expect(stored?.version).toBe(1);
  });
});

describe("AddUpstream: publication request", () => {
  it("requests one upstream_changed publication and puts its version in the event", async () => {
    const { addUpstream, input, store } = setup();
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await addUpstream.execute(input());

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.UPSTREAM_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("stores nothing and records no event when the publication request fails", async () => {
    const { addUpstream, input, store, transaction } = setup();
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(addUpstream.execute(input())).rejects.toThrow("publication down");

    expect(store.isEmpty()).toBe(true);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
