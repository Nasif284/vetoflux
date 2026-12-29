import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryUpstreamsStore } from "../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { InMemoryUpstreamsTransaction } from "../../../../../test/fakes/upstreams/services/in-memory-upstreams-transaction.ts";
import { RecordingCredentialSealer } from "../../../../../test/fakes/upstreams/services/recording-credential-sealer.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { jsonText } from "../../../../../test/unit/json-text.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { FakeToolFingerprinter } from "../../../../../test/fakes/upstreams/services/fake-tool-fingerprinter.ts";
import { ToolFingerprint } from "../../domain/entities/tool-fingerprint.entity.ts";
import { Tool } from "../../domain/entities/tool.entity.ts";
import { ToolStatuses } from "../../domain/enums/tool-status.enum.ts";
import { ToolDefinition } from "../../domain/value-objects/tool-definition.value-object.ts";
import { ToolFingerprintId } from "../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../domain/value-objects/tool-id.value-object.ts";
import { ToolLabels } from "../../domain/value-objects/tool-labels.value-object.ts";
import { CredentialVersion } from "../../domain/entities/credential-version.entity.ts";
import { AuthTypes } from "../../domain/enums/auth-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { UpstreamKinds } from "../../domain/enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../../domain/enums/upstream-status.enum.ts";
import { UpstreamTransports } from "../../domain/enums/upstream-transport.enum.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import { CredentialBinding } from "../../domain/value-objects/credential-binding.value-object.ts";
import { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import type { IUpdateUpstreamInput } from "../ports/use-cases/update-upstream.use-case.port.ts";
import { AddUpstreamUseCase } from "./add-upstream.use-case.ts";
import { UpdateUpstreamUseCase } from "./update-upstream.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const T1 = new Date("2026-12-20T11:00:00Z");
const IP = "198.51.100.9";
const BASE_URL = "https://mcp.example.com/v1";
const NEW_PATH_URL = "https://mcp.example.com/v2";
const NEW_ORIGIN_URL = "https://other.example.org/v1";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const OLD_SECRET = "sk-live-super-secret-1234";
const NEW_SECRET = "sk-live-brand-new-secret-5678";

function setup() {
  const store = new InMemoryUpstreamsStore();
  const transaction = new InMemoryUpstreamsTransaction(store);
  const sealer = new RecordingCredentialSealer();
  sealer.watchTransaction(() => transaction.isOpen);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const addUpstream = new AddUpstreamUseCase({ transaction, sealer, ids, clock });
  const updateUpstream = new UpdateUpstreamUseCase({ transaction, sealer, clock });

  async function seedRemote(): Promise<string> {
    const result = await addUpstream.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      name: "github-mcp",
      kind: UpstreamKinds.MCP_REMOTE,
      baseUrl: BASE_URL,
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      credential: { secret: OLD_SECRET },
    });
    return result.id;
  }

  async function seedLocal(): Promise<string> {
    const result = await addUpstream.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      name: "local-tool",
      kind: UpstreamKinds.MCP_LOCAL,
      transport: UpstreamTransports.STDIO,
      authType: AuthTypes.NONE,
    });
    return result.id;
  }

  function input(
    upstreamId: string,
    overrides: Partial<IUpdateUpstreamInput> = {},
  ): IUpdateUpstreamInput {
    return {
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      upstreamId,
      version: 1,
      ...overrides,
    };
  }

  function observe(upstreamId: string): string {
    const upstream = store.upstreams.get(upstreamId);
    return JSON.stringify({
      version: upstream?.version,
      baseUrl: upstream?.baseUrl?.value,
      status: upstream?.status,
      credentials: store.credentials.map((stored) => [
        stored.metadata.version,
        stored.metadata.isCurrent,
        stored.metadata.hint,
      ]),
      events: store.configChanges.length,
    });
  }

  function parallelRotationWins(upstreamId: string): void {
    const id = UpstreamId.create(upstreamId);
    sealer.duringNextSeal(async () => {
      const { credentials } = transaction.repositories;
      const latest = await credentials.latestFor(id);
      await credentials.retireCurrent(id);
      await credentials.insert({
        workspaceId: WORKSPACE_ID,
        upstreamId: id,
        sealed: {
          ciphertext: new Uint8Array(32),
          nonce: new Uint8Array(12),
          wrappedDek: new Uint8Array(60),
          kekId: "winner",
        },
        metadata: CredentialVersion.create({
          version: (latest?.version ?? 0) + 1,
          hint: "wins",
          kekId: "winner",
          createdAt: T0,
        }),
      });
    });
  }

  return {
    store,
    transaction,
    sealer,
    clock,
    updateUpstream,
    seedRemote,
    seedLocal,
    input,
    observe,
    parallelRotationWins,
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

describe("UpdateUpstream: not found", () => {
  it("answers upstreamNotFound for a malformed id", async () => {
    const { updateUpstream, input } = setup();

    const error = await failureOf(updateUpstream.execute(input("nope", { baseUrl: BASE_URL })));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });

  it("answers upstreamNotFound for an unknown id", async () => {
    const { updateUpstream, input } = setup();

    const error = await failureOf(
      updateUpstream.execute(input(UNKNOWN_ID, { status: UpstreamStatuses.DISABLED })),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });

  it("answers the same upstreamNotFound for another workspace's upstream", async () => {
    const { updateUpstream, input, seedRemote } = setup();
    const id = await seedRemote();

    const error = await failureOf(
      updateUpstream.execute({
        ...input(id, { status: UpstreamStatuses.DISABLED }),
        workspaceId: OTHER_WORKSPACE_ID,
      }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });
});

describe("UpdateUpstream: refusals change nothing", () => {
  it("answers VF_VERSION_CONFLICT for a stale version, with no change and no event", async () => {
    const { store, updateUpstream, input, seedRemote, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);

    const publicationsBefore = store.publications.length;
    const error = await failureOf(
      updateUpstream.execute(input(id, { version: 7, baseUrl: NEW_PATH_URL })),
    );

    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    expect(observe(id)).toBe(before);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("answers VF_CONFLICT for an archived upstream", async () => {
    const { updateUpstream, input, seedRemote, store, observe } = setup();
    const id = await seedRemote();
    store.upstreams.get(id)?.archive(T0, 0, USER_ID);
    const before = observe(id);

    const error = await failureOf(
      updateUpstream.execute(input(id, { status: UpstreamStatuses.DISABLED })),
    );

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(UpstreamsErrors.upstreamArchived().message);
    expect(observe(id)).toBe(before);
  });

  it("refuses to set the status to unreachable", async () => {
    const { updateUpstream, input, seedRemote, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);

    const error = await failureOf(
      updateUpstream.execute(input(id, { status: UpstreamStatuses.UNREACHABLE })),
    );

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toStrictEqual([{ field: "status", rule: ErrorRules.ONE_OF }]);
    expect(observe(id)).toBe(before);
  });

  it.each([
    ["origin", NEW_ORIGIN_URL],
    ["path", NEW_PATH_URL],
  ])("refuses another %s without a credential and seals nothing", async (_part, baseUrl) => {
    const { updateUpstream, input, seedRemote, sealer, observe } = setup();
    const id = await seedRemote();
    sealer.sealedWhileTransactionOpen.length = 0;
    const before = observe(id);

    const error = await failureOf(updateUpstream.execute(input(id, { baseUrl })));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toStrictEqual([{ field: "credential", rule: ErrorRules.REQUIRED }]);
    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(observe(id)).toBe(before);
  });

  it("refuses a credential on an upstream whose auth type is none", async () => {
    const { updateUpstream, input, seedLocal, sealer, observe } = setup();
    const id = await seedLocal();
    const before = observe(id);

    const error = await failureOf(
      updateUpstream.execute(input(id, { credential: { secret: NEW_SECRET } })),
    );

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toStrictEqual(UpstreamsErrors.credentialNotAllowed().details);
    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(observe(id)).toBe(before);
  });

  it("refuses a credential whose shape does not fit the upstream's auth type", async () => {
    const { updateUpstream, input, seedRemote, sealer, observe } = setup();
    const id = await seedRemote();
    sealer.sealedWhileTransactionOpen.length = 0;
    const before = observe(id);

    const error = await failureOf(
      updateUpstream.execute(input(id, { credential: { username: "svc", password: NEW_SECRET } })),
    );

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(observe(id)).toBe(before);
  });
});

describe("UpdateUpstream: failures while storing", () => {
  it("writes nothing when sealing fails", async () => {
    const { updateUpstream, input, seedRemote, sealer, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);
    sealer.failNextSeals();

    const error = await failureOf(
      updateUpstream.execute(input(id, { credential: { secret: NEW_SECRET } })),
    );

    expect(error.code).toBe(ErrorCodes.INTERNAL);
    expect(observe(id)).toBe(before);
  });

  it("answers VF_VERSION_CONFLICT when a parallel rotation won after sealing and writes nothing", async () => {
    const { updateUpstream, input, seedRemote, parallelRotationWins, store } = setup();
    const id = await seedRemote();
    parallelRotationWins(id);
    const eventsBefore = store.configChanges.length;

    const error = await failureOf(
      updateUpstream.execute(input(id, { credential: { secret: NEW_SECRET } })),
    );

    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    expect(store.credentials.map((stored) => stored.metadata.version)).toStrictEqual([1, 2]);
    expect(store.credentials.filter((stored) => stored.metadata.isCurrent)).toHaveLength(1);
    expect(store.credentials.find((stored) => stored.metadata.isCurrent)?.metadata.hint).toBe(
      "wins",
    );
    expect(store.upstreams.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });

  it("rolls back the update when recording the event fails", async () => {
    const { store, updateUpstream, input, seedRemote, transaction, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(
      updateUpstream.execute(input(id, { transport: UpstreamTransports.SSE })),
    ).rejects.toThrow("outbox down");

    expect(observe(id)).toBe(before);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });

  it("rolls back the retired and inserted credential when recording the event fails", async () => {
    const { store, updateUpstream, input, seedRemote, transaction, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(
      updateUpstream.execute(input(id, { credential: { secret: NEW_SECRET } })),
    ).rejects.toThrow("outbox down");

    expect(observe(id)).toBe(before);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });
});

describe("UpdateUpstream: a patch without a credential", () => {
  it("runs one scoped transaction, locks the row and bumps the version", async () => {
    const { updateUpstream, input, seedRemote, transaction, store, clock } = setup();
    const id = await seedRemote();
    transaction.workspacesSeen.length = 0;
    clock.advanceSeconds(3600);

    const result = await updateUpstream.execute(input(id, { transport: UpstreamTransports.SSE }));

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
    expect(transaction.repositories.upstreams.lockedIds).toContain(id);
    expect(result.transport).toBe(UpstreamTransports.SSE);
    expect(result.version).toBe(2);
    expect(result.updatedAt).toStrictEqual(T1);
    expect(store.upstreams.get(id)?.version).toBe(2);
    expect(store.upstreams.get(id)?.transport).toBe(UpstreamTransports.SSE);
  });

  it("seals nothing and keeps the current credential", async () => {
    const { updateUpstream, input, seedRemote, sealer, store } = setup();
    const id = await seedRemote();
    sealer.sealedWhileTransactionOpen.length = 0;

    const result = await updateUpstream.execute(input(id, { transport: UpstreamTransports.SSE }));

    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(store.credentials).toHaveLength(1);
    expect(result.credentialVersion).toBe(1);
    expect(result.credentialHint).toBe(OLD_SECRET.slice(-4));
  });

  it("records upstream.updated with the changed field names and never the URL", async () => {
    const { updateUpstream, input, seedRemote, store } = setup();
    const id = await seedRemote();
    const eventsBefore = store.configChanges.length;

    await updateUpstream.execute(input(id, { transport: UpstreamTransports.SSE }));

    expect(store.configChanges).toHaveLength(eventsBefore + 1);
    const change = store.configChanges[eventsBefore];
    expect(change?.eventType).toBe(ConfigChangeEventTypes.UPSTREAM_UPDATED);
    expect(change?.entityType).toBe(ConfigChangeEntityTypes.UPSTREAM);
    expect(change?.entityId).toBe(id);
    expect(change?.changedFields).toStrictEqual(["transport"]);
    expect(change?.actorUserId?.value).toBe(USER_ID.value);
    expect(change?.actorIp).toBe(IP);
    const text = jsonText(store.configChanges.slice(eventsBefore));
    expect(text).not.toContain("example.com");
    expect(text).not.toContain("example.org");
  });

  it("changes the transport and the status", async () => {
    const { updateUpstream, input, seedRemote } = setup();
    const id = await seedRemote();

    const result = await updateUpstream.execute(
      input(id, { transport: UpstreamTransports.SSE, status: UpstreamStatuses.DISABLED }),
    );

    expect(result.transport).toBe(UpstreamTransports.SSE);
    expect(result.status).toBe(UpstreamStatuses.DISABLED);
  });

  it("records no event and keeps the version when the patch changes nothing", async () => {
    const { updateUpstream, input, seedRemote, store } = setup();
    const id = await seedRemote();
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const result = await updateUpstream.execute(input(id, { baseUrl: BASE_URL }));

    expect(result.version).toBe(1);
    expect(store.upstreams.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });
});

describe("UpdateUpstream: a patch with a credential", () => {
  it("seals with no transaction open for version latest + 1", async () => {
    const { updateUpstream, input, seedRemote, sealer } = setup();
    const id = await seedRemote();
    sealer.sealedWhileTransactionOpen.length = 0;
    sealer.bindings.length = 0;

    await updateUpstream.execute(input(id, { credential: { secret: NEW_SECRET } }));

    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([false]);
    expect(sealer.bindings).toHaveLength(1);
    const expected = CredentialBinding.create({
      workspaceId: WORKSPACE_ID,
      upstreamId: UpstreamId.create(id),
      version: 2,
    });
    expect(sealer.bindings[0]?.associatedData()).toBe(expected.associatedData());
  });

  it("retires the old version and inserts the new one as current", async () => {
    const { updateUpstream, input, seedRemote, store } = setup();
    const id = await seedRemote();

    const result = await updateUpstream.execute(input(id, { credential: { secret: NEW_SECRET } }));

    const versions = store.credentials.map((stored) => [
      stored.metadata.version,
      stored.metadata.isCurrent,
    ]);
    expect(versions).toStrictEqual([
      [1, false],
      [2, true],
    ]);
    expect(result.credentialVersion).toBe(2);
    expect(result.credentialHint).toBe(NEW_SECRET.slice(-4));
    expect(result.version).toBe(2);
  });

  it("records upstream.updated with credential in changedFields, then credential.rotated", async () => {
    const { updateUpstream, input, seedRemote, store } = setup();
    const id = await seedRemote();
    const eventsBefore = store.configChanges.length;

    await updateUpstream.execute(input(id, { credential: { secret: NEW_SECRET } }));

    const changes = store.configChanges.slice(eventsBefore);
    const updated = changes.find(
      (change) => change.eventType === ConfigChangeEventTypes.UPSTREAM_UPDATED,
    );
    const rotated = changes.find(
      (change) => change.eventType === ConfigChangeEventTypes.CREDENTIAL_ROTATED,
    );
    expect(changes).toHaveLength(2);
    expect(updated?.entityType).toBe(ConfigChangeEntityTypes.UPSTREAM);
    expect(updated?.changedFields).toContain("credential");
    expect(rotated?.entityType).toBe(ConfigChangeEntityTypes.UPSTREAM);
    expect(rotated?.entityId).toBe(id);
    expect(rotated?.changedFields).toStrictEqual(["credential"]);
  });

  it("accepts a new origin together with a credential", async () => {
    const { updateUpstream, input, seedRemote, store } = setup();
    const id = await seedRemote();
    const eventsBefore = store.configChanges.length;

    const result = await updateUpstream.execute(
      input(id, { baseUrl: NEW_ORIGIN_URL, credential: { secret: NEW_SECRET } }),
    );

    expect(result.baseUrl).toBe(NEW_ORIGIN_URL);
    expect(result.credentialVersion).toBe(2);
    const updated = store.configChanges.find(
      (change, index) =>
        index >= eventsBefore && change.eventType === ConfigChangeEventTypes.UPSTREAM_UPDATED,
    );
    expect(updated?.changedFields).toStrictEqual(["baseUrl", "credential"]);
  });

  it("never puts the secret, the hint or the URL in the events or the result", async () => {
    const { updateUpstream, input, seedRemote, store } = setup();
    const id = await seedRemote();

    const result = await updateUpstream.execute(
      input(id, { baseUrl: NEW_ORIGIN_URL, credential: { secret: NEW_SECRET } }),
    );

    const events = jsonText(store.configChanges);
    expect(JSON.stringify(result)).not.toContain(NEW_SECRET);
    expect(events).not.toContain(NEW_SECRET);
    expect(events).not.toContain(OLD_SECRET);
    expect(events).not.toContain(NEW_SECRET.slice(-4));
    expect(events).not.toContain("example.org");
  });
});

describe("UpdateUpstream: the tool approvals", () => {
  const TOOL_IDS = [1, 2, 3].map((n) => `0193a5e0-7b1c-7d2e-8f3a-00000000000${String(n)}`);

  function seedApprovedTool(
    store: InMemoryUpstreamsStore,
    upstreamId: string,
    toolId: string,
    change: (tool: Tool) => void = () => undefined,
  ): void {
    const definition = ToolDefinition.create({
      name: `tool_${toolId.slice(-1)}`,
      inputSchema: { type: "object" },
    });
    const fingerprint = ToolFingerprint.record({
      id: ToolFingerprintId.create(toolId.replace("8f3a", "8f3b")),
      toolId: ToolId.create(toolId),
      hashes: new FakeToolFingerprinter().fingerprint(definition),
      definition,
      now: T0,
    });
    const tool = Tool.discover({
      id: ToolId.create(toolId),
      upstreamId: UpstreamId.create(upstreamId),
      fingerprint,
      labels: ToolLabels.conservativeDefault(),
      now: T0,
    });
    fingerprint.approve(USER_ID, T0);
    tool.approve(fingerprint.id, T0);
    change(tool);
    const workspaceId = WORKSPACE_ID.value;
    store.fingerprints.set(fingerprint.id.value, { workspaceId, fingerprint });
    store.tools.set(toolId, { workspaceId, tool });
  }

  it.each([
    ["origin", NEW_ORIGIN_URL],
    ["path", NEW_PATH_URL],
  ])("holds every tool again when the base URL gets another %s", async (_part, baseUrl) => {
    const { updateUpstream, input, seedRemote, store, clock } = setup();
    const id = await seedRemote();
    const [active = "", disabled = "", archived = ""] = TOOL_IDS;
    seedApprovedTool(store, id, active);
    seedApprovedTool(store, id, disabled, (tool) => {
      tool.changeSettings({ status: ToolStatuses.DISABLED }, tool.version, T0);
    });
    seedApprovedTool(store, id, archived, (tool) => {
      tool.archive(T0);
    });
    const versionBefore = store.tools.get(active)?.tool.version ?? 0;
    clock.advanceSeconds(3600);

    await updateUpstream.execute(input(id, { baseUrl, credential: { secret: NEW_SECRET } }));

    const after = TOOL_IDS.map((toolId) => store.tools.get(toolId)?.tool);
    expect(after.map((tool) => tool?.approvedFingerprintId)).toStrictEqual([null, null, null]);
    expect(after.map((tool) => tool?.status)).toStrictEqual([
      ToolStatuses.HELD,
      ToolStatuses.DISABLED,
      ToolStatuses.HELD,
    ]);
    expect(after[0]?.version).toBe(versionBefore + 1);
    expect(after[0]?.updatedAt).toStrictEqual(T1);
    const updated = store.configChanges.findLast(
      (change) => change.eventType === ConfigChangeEventTypes.UPSTREAM_UPDATED,
    );
    expect(updated?.changedFields).toStrictEqual(["baseUrl", "credential", "toolApprovals"]);
  });

  it("keeps the approvals of another upstream's tools", async () => {
    const { updateUpstream, input, seedRemote, store } = setup();
    const id = await seedRemote();
    const [toolId = ""] = TOOL_IDS;
    seedApprovedTool(store, UNKNOWN_ID, toolId);

    await updateUpstream.execute(
      input(id, { baseUrl: NEW_ORIGIN_URL, credential: { secret: NEW_SECRET } }),
    );

    expect(store.tools.get(toolId)?.tool.status).toBe(ToolStatuses.ACTIVE);
  });

  it("keeps the approvals when the base URL stays the same", async () => {
    const { updateUpstream, input, seedRemote, store } = setup();
    const id = await seedRemote();
    const [toolId = ""] = TOOL_IDS;
    seedApprovedTool(store, id, toolId);

    await updateUpstream.execute(
      input(id, {
        baseUrl: BASE_URL,
        transport: UpstreamTransports.SSE,
        credential: { secret: NEW_SECRET },
      }),
    );

    expect(store.tools.get(toolId)?.tool.status).toBe(ToolStatuses.ACTIVE);
  });
});

describe("UpdateUpstream: publication request", () => {
  it("requests one upstream_changed publication and puts its version in the event", async () => {
    const { updateUpstream, input, seedRemote, store } = setup();
    const id = await seedRemote();
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await updateUpstream.execute(input(id, { transport: UpstreamTransports.SSE }));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.UPSTREAM_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("requests one publication for a patch with a credential, one version in both events", async () => {
    const { updateUpstream, input, seedRemote, store } = setup();
    const id = await seedRemote();
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await updateUpstream.execute(input(id, { credential: { secret: NEW_SECRET } }));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.UPSTREAM_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n, 42n]);
  });

  it("rolls back the patch and the new credential when the publication request fails", async () => {
    const { updateUpstream, input, seedRemote, transaction, store, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(
      updateUpstream.execute(input(id, { credential: { secret: NEW_SECRET } })),
    ).rejects.toThrow("publication down");

    expect(observe(id)).toBe(before);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
