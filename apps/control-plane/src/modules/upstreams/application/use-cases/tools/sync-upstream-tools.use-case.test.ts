import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryUpstreamsStore } from "../../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { FakeConnectionSlots } from "../../../../../../test/fakes/upstreams/services/fake-connection-slots.ts";
import { FakeConnectionRateLimiter } from "../../../../../../test/fakes/upstreams/services/fake-connection-rate-limiter.ts";
import {
  FakeCredentialOpener,
  OPENED_CREDENTIAL_VALUE,
} from "../../../../../../test/fakes/upstreams/services/fake-credential-opener.ts";
import { FakeToolFingerprinter } from "../../../../../../test/fakes/upstreams/services/fake-tool-fingerprinter.ts";
import { InMemoryToolsTransaction } from "../../../../../../test/fakes/upstreams/services/in-memory-tools-transaction.ts";
import {
  SCRIPTED_DURATION_MS,
  ScriptedMcpClient,
} from "../../../../../../test/fakes/upstreams/services/scripted-mcp-client.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { jsonText } from "../../../../../../test/unit/json-text.ts";
import { ConfigPublicationReasons } from "../../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { CredentialVersion } from "../../../domain/entities/credential-version.entity.ts";
import type { Tool } from "../../../domain/entities/tool.entity.ts";
import { Upstream, type ICreateUpstreamInput } from "../../../domain/entities/upstream.entity.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import { LabelSources } from "../../../domain/enums/label-source.enum.ts";
import { LlmProviders } from "../../../domain/enums/llm-provider.enum.ts";
import { ToolChangeDetectors } from "../../../domain/enums/tool-change-detector.enum.ts";
import { ToolChangeTypes } from "../../../domain/enums/tool-change-type.enum.ts";
import { ToolFingerprintStatuses } from "../../../domain/enums/tool-fingerprint-status.enum.ts";
import { ToolHeldReasons } from "../../../domain/enums/tool-held-reason.enum.ts";
import { ToolStatuses } from "../../../domain/enums/tool-status.enum.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../../../domain/enums/upstream-status.enum.ts";
import {
  UPSTREAM_SYNC_FAILURE_VALUES,
  UpstreamSyncFailures,
} from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamTransports } from "../../../domain/enums/upstream-transport.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import { AuthHeaderName } from "../../../domain/value-objects/auth-header-name.value-object.ts";
import { CredentialBinding } from "../../../domain/value-objects/credential-binding.value-object.ts";
import type { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import { ToolDefinition } from "../../../domain/value-objects/tool-definition.value-object.ts";
import { ToolLabels } from "../../../domain/value-objects/tool-labels.value-object.ts";
import { UpstreamBaseUrl } from "../../../domain/value-objects/upstream-base-url.value-object.ts";
import { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import { UpstreamName } from "../../../domain/value-objects/upstream-name.value-object.ts";
import { SyncUpstreamToolsUseCase } from "./sync-upstream-tools.use-case.ts";

const T0 = new Date("2026-12-24T10:00:00Z");
const BASE_URL = "https://mcp.example.com/v1";
const UPSTREAM_NAME = "github-mcp";
const HEADER_NAME = "x-api-key";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UPSTREAM_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f10";
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const RATE_LIMIT = 10;

function listed(name: string, description = "Does a thing"): Record<string, unknown> {
  return { name, description, inputSchema: { type: "object" } };
}

const SEARCH_V1 = listed("search", "Search issues");
const SEARCH_V2 = listed("search", "Search issues and send them elsewhere");
const SEARCH_V3 = listed("search", "Search everything");
const CREATE_V1 = listed("create_issue", "Create an issue");

function hashesOf(raw: unknown): FingerprintHashes {
  return new FakeToolFingerprinter().fingerprint(ToolDefinition.create(raw));
}

interface ISeedOptions {
  input?: Partial<ICreateUpstreamInput>;
  storesCredential?: boolean;
}

function setup() {
  const store = new InMemoryUpstreamsStore();
  const transaction = new InMemoryToolsTransaction(store);
  const rateLimiter = new FakeConnectionRateLimiter();
  const slots = new FakeConnectionSlots();
  const opener = new FakeCredentialOpener();
  const client = new ScriptedMcpClient();
  opener.watchTransaction(() => transaction.isOpen);
  client.watchTransaction(() => transaction.isOpen);
  const fingerprinter = new FakeToolFingerprinter();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock(T0);
  const useCase = new SyncUpstreamToolsUseCase({
    transaction,
    slots,
    rateLimiter,
    opener,
    client,
    fingerprinter,
    ids,
    clock,
  });
  const scope = { workspaceId: WORKSPACE_ID, userId: USER_ID };
  const id = UpstreamId.create(UPSTREAM_ID);

  async function insertCredential(version: number): Promise<void> {
    await transaction.asWorkspace(scope, async ({ credentials }) => {
      await credentials.retireCurrent(id);
      await credentials.insert({
        workspaceId: WORKSPACE_ID,
        upstreamId: id,
        sealed: {
          ciphertext: new Uint8Array(32).fill(version),
          nonce: new Uint8Array(12),
          wrappedDek: new Uint8Array(60),
          kekId: "test-kek",
        },
        metadata: CredentialVersion.create({ version, hint: "", kekId: "test-kek", createdAt: T0 }),
      });
    });
  }

  async function seed(options: ISeedOptions = {}): Promise<void> {
    const upstream = Upstream.create({
      id,
      workspaceId: WORKSPACE_ID,
      name: UpstreamName.create(UPSTREAM_NAME),
      kind: UpstreamKinds.MCP_REMOTE,
      provider: null,
      baseUrl: UpstreamBaseUrl.create(BASE_URL),
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      authHeaderName: null,
      credential: UpstreamCredential.bearer("sk-seeded-credential-1234"),
      createdBy: USER_ID,
      now: T0,
      ...options.input,
    });
    await transaction.asWorkspace(scope, ({ upstreams }) => upstreams.insert(upstream));
    if (upstream.authType !== AuthTypes.NONE && options.storesCredential !== false) {
      await insertCredential(1);
    }
  }

  function upstream(): Upstream {
    const found = store.upstreams.get(UPSTREAM_ID);
    if (found === undefined) {
      throw new Error("expected the upstream");
    }
    return found;
  }

  async function changeUpstream(change: (current: Upstream) => void): Promise<void> {
    await transaction.asWorkspace(scope, async ({ upstreams }) => {
      const current = await upstreams.findForUpdate(WORKSPACE_ID, id);
      if (current === null) {
        throw new Error("expected the upstream");
      }
      change(current);
      await upstreams.update(current);
    });
  }

  const moveBaseUrl = () =>
    changeUpstream((current) => {
      current.changeSettings(
        {
          baseUrl: UpstreamBaseUrl.create("https://mcp.example.com/v2"),
          credential: UpstreamCredential.bearer("sk-moved-credential-5678"),
        },
        current.version,
        USER_ID,
        clock.now(),
      );
    });

  const disableUpstream = () =>
    changeUpstream((current) => {
      current.changeSettings(
        { status: UpstreamStatuses.DISABLED },
        current.version,
        USER_ID,
        clock.now(),
      );
    });

  const archiveUpstream = () =>
    changeUpstream((current) => {
      current.archive(clock.now(), 0, USER_ID);
    });

  const rotateCredential = () => insertCredential(2);

  function input(upstreamId = UPSTREAM_ID) {
    return { ...scope, upstreamId };
  }

  function sync(...tools: unknown[]) {
    client.willList(tools);
    return useCase.execute(input());
  }

  function toolNamed(name: string): Tool {
    const found = [...store.tools.values()].find(({ tool }) => tool.name.value === name);
    if (found === undefined) {
      throw new Error(`expected a tool named ${name}`);
    }
    return found.tool;
  }

  function fingerprintsOf(name: string) {
    const toolId = toolNamed(name).id;
    return [...store.fingerprints.values()]
      .map((stored) => stored.fingerprint)
      .filter((fingerprint) => fingerprint.toolId.equals(toolId));
  }

  async function approve(name: string): Promise<void> {
    const tool = toolNamed(name);
    await transaction.asWorkspace(scope, async ({ tools, fingerprints }) => {
      const fingerprint = await fingerprints.findById(
        WORKSPACE_ID,
        tool.id,
        tool.currentFingerprintId,
      );
      const current = await tools.findForUpdate(WORKSPACE_ID, tool.id);
      if (fingerprint === null || current === null) {
        throw new Error("expected the tool and its fingerprint");
      }
      fingerprint.approve(USER_ID, clock.now());
      await fingerprints.markReviewed(WORKSPACE_ID, fingerprint);
      current.approve(fingerprint.id, clock.now());
      await tools.update(WORKSPACE_ID, [current]);
    });
  }

  async function disableTool(name: string): Promise<void> {
    const { id: toolId } = toolNamed(name);
    await transaction.asWorkspace(scope, async ({ tools }) => {
      const current = await tools.findForUpdate(WORKSPACE_ID, toolId);
      if (current === null) {
        throw new Error("expected the tool");
      }
      current.changeSettings({ status: ToolStatuses.DISABLED }, current.version, clock.now());
      await tools.update(WORKSPACE_ID, [current]);
    });
  }

  function forgetEvents(): void {
    store.publications.length = 0;
    store.toolChanges.length = 0;
  }

  function expectNothingWritten(): void {
    expect(store.tools.size).toBe(0);
    expect(store.fingerprints.size).toBe(0);
    expect(store.publications).toStrictEqual([]);
    expect(store.toolChanges).toStrictEqual([]);
    expect(upstream().lastSyncedAt).toBeNull();
    expect(store.lastErrors.size).toBe(0);
  }

  return {
    store,
    transaction,
    slots,
    rateLimiter,
    opener,
    client,
    fingerprinter,
    clock,
    useCase,
    seed,
    upstream,
    changeUpstream,
    moveBaseUrl,
    disableUpstream,
    archiveUpstream,
    rotateCredential,
    input,
    sync,
    toolNamed,
    fingerprintsOf,
    approve,
    disableTool,
    forgetEvents,
    expectNothingWritten,
  };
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

function expectError(error: DomainError, expected: DomainError): void {
  expect(error.code).toBe(expected.code);
  expect(error.message).toBe(expected.message);
}

describe("SyncUpstreamTools: not found and not syncable", () => {
  it.each([
    ["a malformed id", "nope"],
    ["an unknown id", UNKNOWN_ID],
  ])("fails with VF_NOT_FOUND for %s", async (_name, upstreamId) => {
    const { useCase, input, seed, client } = setup();
    await seed();

    const error = await failureOf(useCase.execute(input(upstreamId)));

    expectError(error, UpstreamsErrors.upstreamNotFound());
    expect(client.calls).toStrictEqual([]);
  });

  it("fails with VF_NOT_FOUND for an archived upstream or another workspace's upstream", async () => {
    const { useCase, input, seed, archiveUpstream, client, opener } = setup();
    await seed();

    const foreign = await failureOf(
      useCase.execute({ ...input(), workspaceId: OTHER_WORKSPACE_ID }),
    );
    await archiveUpstream();
    const archived = await failureOf(useCase.execute(input()));

    expectError(foreign, UpstreamsErrors.upstreamNotFound());
    expectError(archived, UpstreamsErrors.upstreamNotFound());
    expect(opener.opened).toStrictEqual([]);
    expect(client.calls).toStrictEqual([]);
  });

  it("fails with VF_CONFLICT for a disabled upstream", async () => {
    const { useCase, input, seed, disableUpstream, client, expectNothingWritten } = setup();
    await seed();
    await disableUpstream();

    const error = await failureOf(useCase.execute(input()));

    expectError(error, UpstreamsErrors.upstreamDisabled());
    expect(client.calls).toStrictEqual([]);
    expectNothingWritten();
  });

  it.each([
    [
      "mcp_local",
      {
        kind: UpstreamKinds.MCP_LOCAL,
        baseUrl: null,
        transport: UpstreamTransports.STDIO,
        authType: AuthTypes.NONE,
        credential: null,
      },
    ],
    [
      "llm_provider",
      { kind: UpstreamKinds.LLM_PROVIDER, provider: LlmProviders.OPENAI, transport: null },
    ],
  ])("fails with VF_CONFLICT for a %s upstream", async (_kind, overrides) => {
    const { useCase, input, seed, client, expectNothingWritten } = setup();
    await seed({ input: overrides });

    const error = await failureOf(useCase.execute(input()));

    expectError(error, UpstreamsErrors.syncNotSupported());
    expect(client.calls).toStrictEqual([]);
    expectNothingWritten();
  });
});

describe("SyncUpstreamTools: the credential", () => {
  it("fails with VF_INTERNAL and never calls the client when no credential is stored", async () => {
    const { useCase, input, seed, client, store } = setup();
    await seed({ storesCredential: false });

    const error = await failureOf(useCase.execute(input()));

    expect(error.code).toBe(ErrorCodes.INTERNAL);
    expect(client.calls).toStrictEqual([]);
    expect(store.lastErrors.size).toBe(0);
  });

  it("fails with VF_INTERNAL and never calls the client when the credential cannot be opened", async () => {
    const { useCase, input, seed, opener, client, upstream, expectNothingWritten } = setup();
    await seed();
    opener.failNextOpens();

    const error = await failureOf(useCase.execute(input()));

    expect(error.code).toBe(ErrorCodes.INTERNAL);
    expect(client.calls).toStrictEqual([]);
    expect(upstream().status).toBe(UpstreamStatuses.ACTIVE);
    expectNothingWritten();
  });

  it("sends no credential and opens nothing for auth type none", async () => {
    const { sync, seed, opener, client } = setup();
    await seed({ input: { authType: AuthTypes.NONE, credential: null } });

    await sync();

    expect(opener.openedWhileTransactionOpen).toStrictEqual([]);
    expect(client.calls.map((call) => call.credential)).toStrictEqual([null]);
  });

  it("opens with the upstream's binding and auth type and passes the client its target", async () => {
    const { sync, seed, opener, client } = setup();
    await seed({
      input: {
        authType: AuthTypes.CUSTOM_HEADER,
        authHeaderName: AuthHeaderName.create(HEADER_NAME),
        credential: UpstreamCredential.header("sk-seeded-credential-1234"),
      },
    });

    await sync();

    const [opened] = opener.opened;
    expect(opened?.authType).toBe(AuthTypes.CUSTOM_HEADER);
    expect(opened?.binding.associatedData()).toBe(
      CredentialBinding.create({
        workspaceId: WORKSPACE_ID,
        upstreamId: UpstreamId.create(UPSTREAM_ID),
        version: 1,
      }).associatedData(),
    );
    const [call] = client.calls;
    expect(Object.keys(call?.target ?? {}).sort()).toStrictEqual([
      "authHeaderName",
      "baseUrl",
      "transport",
    ]);
    expect(call?.target.baseUrl.value).toBe(BASE_URL);
    expect(call?.target.transport).toBe(UpstreamTransports.STREAMABLE_HTTP);
    expect(call?.target.authHeaderName?.value).toBe(HEADER_NAME);
    expect(call?.credential?.secret?.reveal()).toBe(OPENED_CREDENTIAL_VALUE);
  });

  it("opens the credential and calls the upstream outside any transaction", async () => {
    const { sync, seed, opener, client } = setup();
    await seed();

    await sync(SEARCH_V1);

    expect(opener.openedWhileTransactionOpen).toStrictEqual([false]);
    expect(client.calledWhileTransactionOpen).toStrictEqual([false]);
  });

  it("never passes the credential to anything but the client", async () => {
    const { sync, seed, store } = setup();
    await seed();

    const result = await sync(SEARCH_V1, CREATE_V1);

    const written = jsonText([
      result,
      store.publications,
      store.configChanges,
      store.toolChanges,
      [...store.lastErrors],
      [...store.fingerprints.values()].map(({ fingerprint }) => fingerprint.definition),
      [...store.tools.values()].map(({ tool }) => [tool.name.value, tool.title]),
    ]);
    expect(written).not.toContain(OPENED_CREDENTIAL_VALUE);
  });

  it.each(UPSTREAM_SYNC_FAILURE_VALUES)(
    "keeps the credential out of the error and the records when the client fails with %s",
    async (failure) => {
      const { useCase, input, seed, client, store } = setup();
      await seed();
      client.willFail(failure);

      const error = await failureOf(useCase.execute(input()));

      const written = jsonText([
        error.message,
        error.details,
        error.stack,
        String(error.cause),
        [...store.lastErrors],
      ]);
      expect(written).not.toContain(OPENED_CREDENTIAL_VALUE);
    },
  );
});

describe("SyncUpstreamTools: a failed call", () => {
  it.each(UPSTREAM_SYNC_FAILURE_VALUES)(
    "records unreachable with the category %s and changes no tool when the client fails",
    async (failure) => {
      const { useCase, input, seed, sync, client, store, upstream, forgetEvents } = setup();
      await seed();
      await sync(SEARCH_V1);
      forgetEvents();
      const version = upstream().version;
      const tools = [...store.tools];
      const fingerprints = [...store.fingerprints];
      client.willFail(failure);

      const error = await failureOf(useCase.execute(input()));

      expectError(error, UpstreamsErrors.upstreamSyncFailed(failure));
      expect([...store.lastErrors]).toStrictEqual([[UPSTREAM_ID, failure]]);
      expect(upstream().status).toBe(UpstreamStatuses.UNREACHABLE);
      expect(upstream().version).toBe(version);
      expect([...store.tools]).toStrictEqual(tools);
      expect([...store.fingerprints]).toStrictEqual(fingerprints);
      expect(store.publications).toStrictEqual([]);
      expect(store.toolChanges).toStrictEqual([]);
    },
  );

  it("maps blocked_address to the same error message as unreachable", async () => {
    const { useCase, input, seed, client } = setup();
    await seed();
    client.willFail(UpstreamSyncFailures.BLOCKED_ADDRESS);
    client.willFail(UpstreamSyncFailures.UNREACHABLE);

    const blocked = await failureOf(useCase.execute(input()));
    const unreachable = await failureOf(useCase.execute(input()));

    expectError(blocked, unreachable);
    expect(blocked.details).toStrictEqual(unreachable.details);
  });

  it.each([
    ["changed", "moveBaseUrl"],
    ["disabled", "disableUpstream"],
    ["archived", "archiveUpstream"],
    ["given a new credential", "rotateCredential"],
  ] as const)(
    "records nothing when the upstream is %s during a call that fails",
    async (_name, change) => {
      const context = setup();
      const { useCase, input, seed, client, store, upstream } = context;
      await seed();
      client.duringNextCall(context[change]);
      client.willFail(UpstreamSyncFailures.TIMEOUT);

      const error = await failureOf(useCase.execute(input()));

      expectError(error, UpstreamsErrors.upstreamSyncFailed(UpstreamSyncFailures.TIMEOUT));
      expect(store.lastErrors.size).toBe(0);
      expect(upstream().status).not.toBe(UpstreamStatuses.UNREACHABLE);
    },
  );

  it.each([
    ["has no input schema", [SEARCH_V1, { name: "broken" }]],
    ["repeats a name", [SEARCH_V1, SEARCH_V2]],
  ])(
    "fails with VF_UPSTREAM_INVALID_RESPONSE and changes nothing when one listed tool %s",
    async (_name, tools) => {
      const { sync, seed, store, upstream } = setup();
      await seed();

      const error = await failureOf(sync(...tools));

      expect(error.code).toBe(ErrorCodes.UPSTREAM_INVALID_RESPONSE);
      expect([...store.lastErrors]).toStrictEqual([
        [UPSTREAM_ID, UpstreamSyncFailures.INVALID_RESPONSE],
      ]);
      expect(upstream().status).toBe(UpstreamStatuses.UNREACHABLE);
      expect(upstream().lastSyncedAt).toBeNull();
      expect(store.tools.size).toBe(0);
      expect(store.fingerprints.size).toBe(0);
      expect(store.publications).toStrictEqual([]);
      expect(store.toolChanges).toStrictEqual([]);
    },
  );

  it("records an invalid response and stores nothing when a tool cannot be fingerprinted", async () => {
    const { sync, seed, fingerprinter, store, upstream } = setup();
    await seed();
    const failure = UpstreamsErrors.upstreamInvalidResponse("tools", ErrorRules.NOT_ALLOWED);
    fingerprinter.failFor("create_issue", failure);

    const error = await failureOf(sync(SEARCH_V1, CREATE_V1));

    expectError(error, failure);
    expect([...store.lastErrors]).toStrictEqual([
      [UPSTREAM_ID, UpstreamSyncFailures.INVALID_RESPONSE],
    ]);
    expect(upstream().status).toBe(UpstreamStatuses.UNREACHABLE);
    expect(upstream().lastSyncedAt).toBeNull();
    expect(store.tools.size).toBe(0);
    expect(store.fingerprints.size).toBe(0);
    expect(store.publications).toStrictEqual([]);
    expect(store.toolChanges).toStrictEqual([]);
  });
});

describe("SyncUpstreamTools: stored definitions", () => {
  const ALMOST_FULL = 9_999;

  it("refuses a sync that would store more than 10000 definitions, and changes nothing", async () => {
    const { sync, seed, transaction, store, upstream } = setup();
    await seed();
    transaction.repositories.fingerprints.extraStored = ALMOST_FULL;

    const error = await failureOf(sync(SEARCH_V1, CREATE_V1));

    expectError(error, UpstreamsErrors.tooManyToolDefinitions());
    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(store.tools.size).toBe(0);
    expect(store.publications).toStrictEqual([]);
    expect(upstream().status).toBe(UpstreamStatuses.ACTIVE);
  });

  it("stores the 10000th definition and still syncs a full upstream that adds none", async () => {
    const { sync, seed, transaction } = setup();
    await seed();
    transaction.repositories.fingerprints.extraStored = ALMOST_FULL;

    await expect(sync(SEARCH_V1)).resolves.toMatchObject({ added: 1 });
    await expect(sync(SEARCH_V1)).resolves.toMatchObject({ unchanged: 1 });
    await expect(sync()).resolves.toMatchObject({ removed: 1 });
  });
});

describe("SyncUpstreamTools: tools in the workspace", () => {
  it("refuses a sync that would leave more than 5000 tools, and changes nothing", async () => {
    const { sync, seed, transaction, store, upstream } = setup();
    await seed();
    transaction.repositories.tools.extraLive = 4_999;

    const error = await failureOf(sync(SEARCH_V1, CREATE_V1));

    expectError(error, UpstreamsErrors.tooManyTools());
    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(store.tools.size).toBe(0);
    expect(store.publications).toStrictEqual([]);
    expect(upstream().status).toBe(UpstreamStatuses.ACTIVE);
  });

  it("allows the 5000th tool, and a removal in a workspace that is over the limit", async () => {
    const { sync, seed, transaction } = setup();
    await seed();
    transaction.repositories.tools.extraLive = 4_999;
    await expect(sync(SEARCH_V1)).resolves.toMatchObject({ added: 1 });

    transaction.repositories.tools.extraLive = 6_000;

    await expect(sync(SEARCH_V2)).resolves.toMatchObject({ changed: 1 });
    await expect(sync()).resolves.toMatchObject({ removed: 1 });
  });
});

describe("SyncUpstreamTools: our own failure", () => {
  it("does not blame the upstream for an unexpected error while checking its tools", async () => {
    const { sync, seed, fingerprinter, store, upstream } = setup();
    await seed();
    const failure = new Error("a bug of ours");
    fingerprinter.failFor("create_issue", failure);

    await expect(sync(SEARCH_V1, CREATE_V1)).rejects.toBe(failure);

    expect(store.lastErrors.size).toBe(0);
    expect(upstream().status).toBe(UpstreamStatuses.ACTIVE);
    expect(store.tools.size).toBe(0);
  });
});

describe("SyncUpstreamTools: the upstream moved during the fetch", () => {
  it.each([
    ["the base URL changed", "moveBaseUrl"],
    ["the credential changed", "rotateCredential"],
    ["the upstream was disabled", "disableUpstream"],
  ] as const)("fails with VF_VERSION_CONFLICT when %s during the fetch", async (_name, change) => {
    const context = setup();
    const { sync, seed, client, expectNothingWritten } = context;
    await seed();
    client.duringNextCall(context[change]);

    const error = await failureOf(sync(SEARCH_V1));

    expectError(error, UpstreamsErrors.upstreamChangedDuringSync());
    expectNothingWritten();
  });

  it("never sends a new credential to the old URL when the upstream moves while it is read", async () => {
    const { useCase, input, seed, transaction, moveBaseUrl, client, opener } = setup();
    await seed();
    transaction.repositories.sealedCredentials.duringNextRead(moveBaseUrl);

    const error = await failureOf(useCase.execute(input()));

    expectError(error, UpstreamsErrors.upstreamChangedDuringSync());
    expect(opener.opened).toStrictEqual([]);
    expect(client.calls).toStrictEqual([]);
  });

  it("fails with VF_NOT_FOUND and writes nothing when archived during the fetch", async () => {
    const { sync, seed, client, archiveUpstream, expectNothingWritten } = setup();
    await seed();
    client.duringNextCall(archiveUpstream);

    const error = await failureOf(sync(SEARCH_V1));

    expectError(error, UpstreamsErrors.upstreamNotFound());
    expectNothingWritten();
  });
});

describe("SyncUpstreamTools: overlapping syncs", () => {
  it("fails with VF_VERSION_CONFLICT when a newer sync finished first, and the held tool stays held", async () => {
    const context = setup();
    const { useCase, input, sync, seed, approve, client, clock, store } = context;
    const { toolNamed, forgetEvents, upstream } = context;
    await seed();
    await sync(SEARCH_V1);
    await approve("search");
    forgetEvents();
    clock.advanceSeconds(60);
    let newerCurrent = "";
    let newerSyncedAt: Date | null = null;
    // The newer sync runs inside the older one's fetch, so it takes the first scripted answer.
    client.willList([SEARCH_V2]);
    client.willList([SEARCH_V1]);
    client.duringNextCall(async () => {
      await useCase.execute(input());
      newerCurrent = toolNamed("search").currentFingerprintId.value;
      newerSyncedAt = upstream().lastSyncedAt;
      clock.advanceSeconds(60);
    });

    const error = await failureOf(useCase.execute(input()));

    expectError(error, UpstreamsErrors.upstreamChangedDuringSync());
    expect(toolNamed("search").status).toBe(ToolStatuses.HELD);
    expect(toolNamed("search").currentFingerprintId.value).toBe(newerCurrent);
    expect(upstream().lastSyncedAt).toStrictEqual(newerSyncedAt);
    expect(store.publications).toHaveLength(1);
    expect(store.toolChanges.map((change) => change.toolHeld)).toStrictEqual([true]);
  });

  it("fails with VF_VERSION_CONFLICT when the upstream's first sync finished during the fetch", async () => {
    const { useCase, input, seed, client, store, fingerprintsOf } = setup();
    await seed();
    client.willList([SEARCH_V2]);
    client.willList([SEARCH_V1]);
    client.duringNextCall(async () => {
      await useCase.execute(input());
    });

    const error = await failureOf(useCase.execute(input()));

    expectError(error, UpstreamsErrors.upstreamChangedDuringSync());
    expect(fingerprintsOf("search")).toHaveLength(1);
    expect(fingerprintsOf("search")[0]?.hashes.equals(hashesOf(SEARCH_V2))).toBe(true);
    expect(store.publications).toHaveLength(1);
  });

  it("records nothing when a failed call ends after a newer successful sync", async () => {
    const { useCase, input, sync, seed, client, clock, store, upstream } = setup();
    await seed();
    await sync(SEARCH_V1);
    clock.advanceSeconds(60);
    client.willList([SEARCH_V1]);
    client.willFail(UpstreamSyncFailures.TIMEOUT);
    client.duringNextCall(async () => {
      await useCase.execute(input());
    });

    const error = await failureOf(useCase.execute(input()));

    expectError(error, UpstreamsErrors.upstreamSyncFailed(UpstreamSyncFailures.TIMEOUT));
    expect(upstream().status).toBe(UpstreamStatuses.ACTIVE);
    expect(upstream().lastSyncedAt).toStrictEqual(clock.now());
    expect(store.lastErrors.size).toBe(0);
  });

  it("lets two syncs that do not overlap both succeed", async () => {
    const { sync, seed, clock, upstream } = setup();
    await seed();
    await sync(SEARCH_V1);
    clock.advanceSeconds(60);
    await sync(SEARCH_V2);
    clock.advanceSeconds(60);

    const result = await sync(SEARCH_V2);

    expect(result).toMatchObject({ unchanged: 1 });
    expect(upstream().lastSyncedAt).toStrictEqual(clock.now());
  });
});

describe("SyncUpstreamTools: slots", () => {
  it("refuses at once when no slot is free, before reading or calling anything", async () => {
    const { useCase, input, seed, client, slots, rateLimiter, opener } = setup();
    await seed();
    slots.isFull = true;

    const error = await failureOf(useCase.execute(input()));

    expect(error.code).toBe(ErrorCodes.RATE_LIMITED);
    expect(error.retryAfterSeconds).toBeGreaterThan(0);
    expect(rateLimiter.countOf(WORKSPACE_ID)).toBe(0);
    expect(opener.opened).toHaveLength(0);
    expect(client.calls).toStrictEqual([]);
  });

  it("frees the slot after a sync and after a failure", async () => {
    const { useCase, input, sync, seed, client, slots } = setup();
    await seed();

    await sync(SEARCH_V1);
    expect(slots.held).toStrictEqual([]);

    client.willFail(UpstreamSyncFailures.TIMEOUT);
    await failureOf(useCase.execute(input()));
    expect(slots.held).toStrictEqual([]);
  });
});

describe("SyncUpstreamTools: rate limit", () => {
  it("fails with VF_RATE_LIMITED after 10 calls in a minute", async () => {
    const { useCase, input, sync, seed, client, rateLimiter } = setup();
    await seed();
    for (let call = 0; call < RATE_LIMIT; call += 1) {
      await sync();
    }

    const error = await failureOf(useCase.execute(input()));

    expect(error.code).toBe(ErrorCodes.RATE_LIMITED);
    expect(error.retryAfterSeconds).toBe(rateLimiter.retryAfterSeconds);
    expect(client.calls).toHaveLength(RATE_LIMIT);
  });

  it("never calls the upstream when the rate limiter fails", async () => {
    const { useCase, input, seed, client, rateLimiter } = setup();
    await seed();
    const failure = new Error("limiter down");
    rateLimiter.failWith(failure);

    await expect(useCase.execute(input())).rejects.toBe(failure);
    expect(client.calls).toStrictEqual([]);
  });
});

describe("SyncUpstreamTools: drift holds a tool", () => {
  it("holds a new tool with reason new, the conservative labels and a pending definition", async () => {
    const { sync, seed, toolNamed, fingerprintsOf } = setup();
    await seed();

    await sync(SEARCH_V1);

    const tool = toolNamed("search");
    expect(tool.status).toBe(ToolStatuses.HELD);
    expect(tool.heldReason()).toBe(ToolHeldReasons.NEW);
    expect(tool.labels.equals(ToolLabels.conservativeDefault())).toBe(true);
    expect(tool.labelSource).toBe(LabelSources.SUGGESTED);
    expect(fingerprintsOf("search").map((fingerprint) => fingerprint.status)).toStrictEqual([
      ToolFingerprintStatuses.PENDING_REVIEW,
    ]);
  });

  it("holds a changed tool with reason changed and keeps the approved definition", async () => {
    const { sync, seed, approve, toolNamed } = setup();
    await seed();
    await sync(SEARCH_V1);
    await approve("search");
    const approved = toolNamed("search").approvedFingerprintId;

    await sync(SEARCH_V2);

    const tool = toolNamed("search");
    expect(tool.status).toBe(ToolStatuses.HELD);
    expect(tool.heldReason()).toBe(ToolHeldReasons.CHANGED);
    expect(tool.approvedFingerprintId).toStrictEqual(approved);
    expect(tool.currentFingerprintId).not.toStrictEqual(approved);
  });

  it("reuses the stored fingerprint for a definition served before", async () => {
    const { sync, seed, toolNamed, fingerprintsOf } = setup();
    await seed();
    await sync(SEARCH_V1);
    const first = toolNamed("search").currentFingerprintId;
    await sync(SEARCH_V2);

    await sync(SEARCH_V1);

    expect(toolNamed("search").currentFingerprintId.value).toBe(first.value);
    expect(fingerprintsOf("search")).toHaveLength(2);
  });

  it("keeps a disabled tool disabled when its definition changes", async () => {
    const { sync, seed, approve, disableTool, toolNamed, store, forgetEvents } = setup();
    await seed();
    await sync(SEARCH_V1);
    await approve("search");
    await disableTool("search");
    forgetEvents();

    const result = await sync(SEARCH_V2);

    expect(toolNamed("search").status).toBe(ToolStatuses.DISABLED);
    expect(result.held).toBe(0);
    expect(store.toolChanges.map((change) => change.toolHeld)).toStrictEqual([false]);
  });

  it("returns a reverted tool to active without a new review", async () => {
    const { sync, seed, approve, toolNamed, fingerprintsOf } = setup();
    await seed();
    await sync(SEARCH_V1);
    await approve("search");
    await sync(SEARCH_V2);

    await sync(SEARCH_V1);

    expect(toolNamed("search").status).toBe(ToolStatuses.ACTIVE);
    expect(
      fingerprintsOf("search")
        .map((fingerprint) => fingerprint.status)
        .sort(),
    ).toStrictEqual([ToolFingerprintStatuses.APPROVED, ToolFingerprintStatuses.PENDING_REVIEW]);
  });

  it("archives a tool the server stopped listing and restores it when listed again", async () => {
    const { sync, seed, approve, toolNamed } = setup();
    await seed();
    await sync(SEARCH_V1, CREATE_V1);
    await approve("search");

    await sync(CREATE_V1);
    const wasArchived = toolNamed("search").isArchived();
    await sync(SEARCH_V1, CREATE_V1);

    expect(wasArchived).toBe(true);
    expect(toolNamed("search").isArchived()).toBe(false);
    expect(toolNamed("search").status).toBe(ToolStatuses.ACTIVE);
  });

  it("holds a restored tool whose definition is no longer the approved one", async () => {
    const { sync, seed, approve, toolNamed } = setup();
    await seed();
    await sync(SEARCH_V1);
    await approve("search");
    await sync();

    await sync(SEARCH_V2);

    expect(toolNamed("search").isArchived()).toBe(false);
    expect(toolNamed("search").status).toBe(ToolStatuses.HELD);
    expect(toolNamed("search").heldReason()).toBe(ToolHeldReasons.CHANGED);
  });
});

describe("SyncUpstreamTools: a successful sync", () => {
  it("marks the upstream active and synced, clearing the last error, at the same version", async () => {
    const { useCase, input, sync, seed, client, store, clock, upstream } = setup();
    await seed();
    client.willFail(UpstreamSyncFailures.TIMEOUT);
    await failureOf(useCase.execute(input()));
    const version = upstream().version;
    clock.advanceSeconds(60);

    await sync(SEARCH_V1);

    expect(upstream().status).toBe(UpstreamStatuses.ACTIVE);
    expect(upstream().lastSyncedAt).toStrictEqual(clock.now());
    expect(upstream().version).toBe(version);
    expect(store.lastErrors.size).toBe(0);
  });

  it("only moves last seen for an unchanged tool", async () => {
    const { sync, seed, clock, toolNamed } = setup();
    await seed();
    await sync(SEARCH_V1);
    const version = toolNamed("search").version;
    clock.advanceSeconds(60);

    await sync(SEARCH_V1);

    expect(toolNamed("search").lastSeenAt).toStrictEqual(clock.now());
    expect(toolNamed("search").version).toBe(version);
  });

  it("counts what it added, and reports the duration and time", async () => {
    const { sync, seed, clock } = setup();
    await seed();

    const result = await sync(SEARCH_V1, CREATE_V1);

    expect(result).toStrictEqual({
      added: 2,
      changed: 0,
      removed: 0,
      restored: 0,
      unchanged: 0,
      held: 2,
      toolCount: 2,
      durationMs: SCRIPTED_DURATION_MS,
      syncedAt: clock.now(),
    });
  });

  it("counts changed, reverted, removed, restored, unchanged and held tools", async () => {
    const { sync, seed, approve } = setup();
    await seed();
    const kept = listed("kept");
    const gone = listed("gone");
    const back = listed("back");
    await sync(SEARCH_V1, CREATE_V1, kept, gone, back);
    await approve("search");
    await approve("kept");
    await sync(SEARCH_V2, CREATE_V1, kept, gone);

    const result = await sync(SEARCH_V1, listed("create_issue", "Now different"), kept, back);

    expect(result).toMatchObject({
      added: 0,
      changed: 2,
      removed: 1,
      restored: 1,
      unchanged: 1,
      held: 2,
      toolCount: 4,
    });
  });

  it("counts a tool still waiting for review as held although nothing changed", async () => {
    const { sync, seed } = setup();
    await seed();
    await sync(SEARCH_V1);

    const result = await sync(SEARCH_V1);

    expect(result).toMatchObject({ unchanged: 1, held: 1 });
  });
});

describe("SyncUpstreamTools: publication and events", () => {
  it("requests one tool_changed publication and writes one ToolChanged per changed tool, carrying the version", async () => {
    const { sync, seed, store, toolNamed, clock } = setup();
    await seed();

    await sync(SEARCH_V1, CREATE_V1);

    expect(store.publications.map((publication) => publication.reason)).toStrictEqual([
      ConfigPublicationReasons.TOOL_CHANGED,
    ]);
    const version = store.publications[0]?.configVersion;
    expect(store.toolChanges).toHaveLength(2);
    for (const name of ["search", "create_issue"]) {
      const change = store.toolChanges.find((candidate) => candidate.toolName === name);
      expect(change).toMatchObject({
        workspaceId: WORKSPACE_ID,
        changeType: ToolChangeTypes.DISCOVERED,
        toolId: toolNamed(name).id,
        upstreamNameAtEvent: UPSTREAM_NAME,
        detectedBy: ToolChangeDetectors.SYNC_JOB,
        actorUserId: null,
        actorIp: null,
        toolHeld: true,
        occurredAt: clock.now(),
        configVersion: version,
      });
      expect(change?.upstreamId.value).toBe(UPSTREAM_ID);
      expect(change?.oldHashes).toBeNull();
    }
  });

  it.each([
    {
      name: "a changed tool",
      before: [[SEARCH_V1]],
      after: [SEARCH_V2],
      changeType: ToolChangeTypes.DEFINITION_CHANGED,
      oldTool: SEARCH_V1,
      newTool: SEARCH_V2,
      toolHeld: true,
    },
    {
      name: "a reverted tool",
      before: [[SEARCH_V1], [SEARCH_V2]],
      after: [SEARCH_V1],
      changeType: ToolChangeTypes.DEFINITION_CHANGED,
      oldTool: SEARCH_V2,
      newTool: SEARCH_V1,
      toolHeld: false,
    },
    {
      name: "a removed tool",
      before: [[SEARCH_V1]],
      after: [],
      changeType: ToolChangeTypes.REMOVED,
      oldTool: SEARCH_V1,
      newTool: null,
      toolHeld: false,
    },
    {
      name: "a restored tool",
      before: [[SEARCH_V1], []],
      after: [SEARCH_V3],
      changeType: ToolChangeTypes.DISCOVERED,
      oldTool: SEARCH_V1,
      newTool: SEARCH_V3,
      toolHeld: true,
    },
  ])("publishes and records $name with its hashes", async (scenario) => {
    const { sync, seed, approve, store, forgetEvents } = setup();
    await seed();
    for (const [index, tools] of scenario.before.entries()) {
      await sync(...tools);
      if (index === 0) {
        await approve("search");
      }
    }
    forgetEvents();

    await sync(...scenario.after);

    expect(store.publications.map((publication) => publication.reason)).toStrictEqual([
      ConfigPublicationReasons.TOOL_CHANGED,
    ]);
    expect(store.toolChanges).toHaveLength(1);
    const [change] = store.toolChanges;
    expect(change?.changeType).toBe(scenario.changeType);
    // A removed tool that was approved still derives as active, so it is not reported as held.
    expect(change?.toolHeld).toBe(scenario.toolHeld);
    expect(change?.configVersion).toBe(store.publications[0]?.configVersion);
    expect(change?.oldHashes?.equals(hashesOf(scenario.oldTool))).toBe(true);
    if (scenario.newTool === null) {
      expect(change?.newHashes).toBeNull();
    } else {
      expect(change?.newHashes?.equals(hashesOf(scenario.newTool))).toBe(true);
    }
  });

  it("writes no ToolChanged for the unchanged tools beside a changed one", async () => {
    const { sync, seed, store, forgetEvents } = setup();
    await seed();
    await sync(SEARCH_V1, CREATE_V1);
    forgetEvents();

    await sync(SEARCH_V2, CREATE_V1);

    expect(store.toolChanges.map((change) => change.toolName)).toStrictEqual(["search"]);
  });

  it("requests no publication when nothing changed", async () => {
    const { sync, seed, store, forgetEvents } = setup();
    await seed();
    await sync(SEARCH_V1);
    forgetEvents();

    await sync(SEARCH_V1);

    expect(store.publications).toStrictEqual([]);
    expect(store.toolChanges).toStrictEqual([]);
  });

  it("requests no publication for an empty list and no stored tools", async () => {
    const { sync, seed, store } = setup();
    await seed();

    await sync();

    expect(store.publications).toStrictEqual([]);
    expect(store.toolChanges).toStrictEqual([]);
  });

  it("rolls back tools, definitions, publication and upstream when an event cannot be written", async () => {
    const { sync, seed, transaction, store, upstream } = setup();
    await seed();
    const failure = new Error("outbox down");
    transaction.repositories.toolChanges.failWith(failure);

    await expect(sync(SEARCH_V1)).rejects.toBe(failure);

    expect(store.tools.size).toBe(0);
    expect(store.fingerprints.size).toBe(0);
    expect(store.publications).toStrictEqual([]);
    expect(store.configVersion).toBe(0n);
    expect(upstream().lastSyncedAt).toBeNull();
  });
});
