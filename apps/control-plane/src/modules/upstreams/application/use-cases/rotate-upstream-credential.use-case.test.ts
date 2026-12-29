import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryUpstreamsStore } from "../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { InMemoryUpstreamsTransaction } from "../../../../../test/fakes/upstreams/services/in-memory-upstreams-transaction.ts";
import { RecordingCredentialSealer } from "../../../../../test/fakes/upstreams/services/recording-credential-sealer.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { jsonText } from "../../../../../test/unit/json-text.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { CredentialVersion } from "../../domain/entities/credential-version.entity.ts";
import { AuthTypes } from "../../domain/enums/auth-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { UpstreamKinds } from "../../domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "../../domain/enums/upstream-transport.enum.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import { CredentialBinding } from "../../domain/value-objects/credential-binding.value-object.ts";
import { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import type { IRotateUpstreamCredentialInput } from "../ports/use-cases/rotate-upstream-credential.use-case.port.ts";
import { AddUpstreamUseCase } from "./add-upstream.use-case.ts";
import { RotateUpstreamCredentialUseCase } from "./rotate-upstream-credential.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const IP = "198.51.100.9";
const BASE_URL = "https://mcp.example.com/v1";
const HEADER_NAME = "x-api-key";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const OLD_SECRET = "sk-live-super-secret-1234";
const NEW_SECRET = "sk-live-brand-new-secret-5678";
const THIRD_SECRET = "sk-live-third-secret-abcd";

function setup() {
  const store = new InMemoryUpstreamsStore();
  const transaction = new InMemoryUpstreamsTransaction(store);
  const sealer = new RecordingCredentialSealer();
  sealer.watchTransaction(() => transaction.isOpen);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const addUpstream = new AddUpstreamUseCase({ transaction, sealer, ids, clock });
  const rotate = new RotateUpstreamCredentialUseCase({ transaction, sealer, clock });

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
    sealer.sealedWhileTransactionOpen.length = 0;
    sealer.bindings.length = 0;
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
    overrides: Partial<IRotateUpstreamCredentialInput> = {},
  ): IRotateUpstreamCredentialInput {
    return {
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      upstreamId,
      authType: AuthTypes.BEARER,
      credential: { secret: NEW_SECRET },
      ...overrides,
    };
  }

  function observe(upstreamId: string): string {
    const upstream = store.upstreams.get(upstreamId);
    return JSON.stringify({
      version: upstream?.version,
      authType: upstream?.authType,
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
    rotate,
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

describe("RotateUpstreamCredential: not found", () => {
  it("answers upstreamNotFound for a malformed id", async () => {
    const { rotate, input } = setup();

    const error = await failureOf(rotate.execute(input("nope")));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });

  it("answers upstreamNotFound for an unknown id", async () => {
    const { rotate, input } = setup();

    const error = await failureOf(rotate.execute(input(UNKNOWN_ID)));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });

  it("answers the same upstreamNotFound for another workspace's upstream and seals nothing", async () => {
    const { rotate, input, seedRemote, sealer, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);

    const error = await failureOf(
      rotate.execute({ ...input(id), workspaceId: OTHER_WORKSPACE_ID }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(observe(id)).toBe(before);
  });
});

describe("RotateUpstreamCredential: failures while storing", () => {
  it("answers VF_VERSION_CONFLICT when the latest version changed after sealing", async () => {
    const { rotate, input, seedRemote, parallelRotationWins, store } = setup();
    const id = await seedRemote();
    parallelRotationWins(id);
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const error = await failureOf(rotate.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    expect(store.credentials.map((stored) => stored.metadata.version)).toStrictEqual([1, 2]);
    const current = store.credentials.filter((stored) => stored.metadata.isCurrent);
    expect(current).toHaveLength(1);
    expect(current[0]?.metadata.hint).toBe("wins");
    expect(store.upstreams.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("writes nothing when sealing fails", async () => {
    const { rotate, input, seedRemote, sealer, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);
    sealer.failNextSeals();

    const error = await failureOf(rotate.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.INTERNAL);
    expect(observe(id)).toBe(before);
  });

  it("rolls the rotation back when recording the event fails", async () => {
    const { store, rotate, input, seedRemote, transaction, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(rotate.execute(input(id))).rejects.toThrow("outbox down");

    expect(observe(id)).toBe(before);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });
});

describe("RotateUpstreamCredential: refusals before sealing", () => {
  it("answers VF_CONFLICT for an archived upstream and seals nothing", async () => {
    const { rotate, input, seedRemote, sealer, store, observe } = setup();
    const id = await seedRemote();
    store.upstreams.get(id)?.archive(T0, 0, USER_ID);
    const before = observe(id);

    const error = await failureOf(rotate.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(UpstreamsErrors.upstreamArchived().message);
    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(observe(id)).toBe(before);
  });

  it("refuses an auth type the upstream kind does not allow and seals nothing", async () => {
    const { rotate, input, seedLocal, sealer, observe } = setup();
    const id = await seedLocal();
    const before = observe(id);

    const error = await failureOf(rotate.execute(input(id, { authType: AuthTypes.BEARER })));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(observe(id)).toBe(before);
  });

  it("refuses a credential whose shape does not fit the auth type and seals nothing", async () => {
    const { rotate, input, seedRemote, sealer, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);

    const error = await failureOf(
      rotate.execute(input(id, { authType: AuthTypes.BASIC, credential: { secret: NEW_SECRET } })),
    );

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(observe(id)).toBe(before);
  });

  it("refuses custom_header auth without a header name and seals nothing", async () => {
    const { rotate, input, seedRemote, sealer, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);

    const error = await failureOf(rotate.execute(input(id, { authType: AuthTypes.CUSTOM_HEADER })));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(observe(id)).toBe(before);
  });
});

describe("RotateUpstreamCredential: sealing", () => {
  it("seals with no transaction open, bound to version latest + 1", async () => {
    const { rotate, input, seedRemote, sealer } = setup();
    const id = await seedRemote();

    await rotate.execute(input(id));

    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([false]);
    const expected = CredentialBinding.create({
      workspaceId: WORKSPACE_ID,
      upstreamId: UpstreamId.create(id),
      version: 2,
    });
    expect(sealer.bindings[0]?.associatedData()).toBe(expected.associatedData());
  });

  it("binds version 3 after a second rotation", async () => {
    const { rotate, input, seedRemote, sealer } = setup();
    const id = await seedRemote();

    await rotate.execute(input(id));
    await rotate.execute(input(id, { credential: { secret: THIRD_SECRET } }));

    expect(sealer.bindings.map((binding) => binding.version)).toStrictEqual([2, 3]);
  });
});

describe("RotateUpstreamCredential: success", () => {
  it("marks the old version not current and stores the new one as current", async () => {
    const { rotate, input, seedRemote, store } = setup();
    const id = await seedRemote();

    await rotate.execute(input(id));

    const versions = store.credentials.map((stored) => [
      stored.metadata.version,
      stored.metadata.isCurrent,
    ]);
    expect(versions).toStrictEqual([
      [1, false],
      [2, true],
    ]);
  });

  it("reads then writes in two scoped transactions, locks the row and bumps the version", async () => {
    const { rotate, input, seedRemote, transaction, store } = setup();
    const id = await seedRemote();
    transaction.workspacesSeen.length = 0;

    const result = await rotate.execute(input(id));

    expect(transaction.workspacesSeen).toHaveLength(2);
    for (const scope of transaction.workspacesSeen) {
      expect(scope.workspaceId.equals(WORKSPACE_ID)).toBe(true);
      expect(scope.userId.value).toBe(USER_ID.value);
    }
    expect(transaction.repositories.upstreams.lockedIds).toContain(id);
    expect(result.version).toBe(2);
    expect(store.upstreams.get(id)?.version).toBe(2);
  });

  it("answers the new credential version and hint", async () => {
    const { rotate, input, seedRemote } = setup();
    const id = await seedRemote();

    const result = await rotate.execute(input(id));

    expect(result.credentialVersion).toBe(2);
    expect(result.credentialHint).toBe(NEW_SECRET.slice(-4));
  });

  it("updates the auth type and the header name", async () => {
    const { rotate, input, seedRemote, store } = setup();
    const id = await seedRemote();

    const result = await rotate.execute(
      input(id, { authType: AuthTypes.CUSTOM_HEADER, authHeaderName: HEADER_NAME }),
    );

    expect(result.authType).toBe(AuthTypes.CUSTOM_HEADER);
    expect(result.authHeaderName).toBe(HEADER_NAME);
    expect(store.upstreams.get(id)?.authType).toBe(AuthTypes.CUSTOM_HEADER);
    expect(store.upstreams.get(id)?.authHeaderName?.value).toBe(HEADER_NAME);
  });

  it("records credential.rotated for the upstream, naming the credential as changed", async () => {
    const { rotate, input, seedRemote, store } = setup();
    const id = await seedRemote();
    const eventsBefore = store.configChanges.length;

    await rotate.execute(input(id));

    expect(store.configChanges).toHaveLength(eventsBefore + 1);
    const change = store.configChanges[eventsBefore];
    expect(change?.eventType).toBe(ConfigChangeEventTypes.CREDENTIAL_ROTATED);
    expect(change?.entityType).toBe(ConfigChangeEntityTypes.UPSTREAM);
    expect(change?.entityId).toBe(id);
    expect(change?.actorUserId?.value).toBe(USER_ID.value);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toStrictEqual(["credential"]);
  });

  it("lists a changed auth type and header name in credential.rotated, so a downgrade shows", async () => {
    const { rotate, input, seedRemote, store } = setup();
    const id = await seedRemote();
    const eventsBefore = store.configChanges.length;

    await rotate.execute(
      input(id, { authType: AuthTypes.CUSTOM_HEADER, authHeaderName: HEADER_NAME }),
    );

    expect(store.configChanges[eventsBefore]?.changedFields).toStrictEqual([
      "credential",
      "authType",
      "authHeaderName",
    ]);
  });

  it("never puts the secret, the hint, the URL or sealed bytes in the events or the result", async () => {
    const { rotate, input, seedRemote, store } = setup();
    const id = await seedRemote();

    const result = await rotate.execute(input(id));

    const events = jsonText(store.configChanges);
    expect(JSON.stringify(result)).not.toContain(NEW_SECRET);
    expect(JSON.stringify(result)).not.toContain("ciphertext");
    expect(events).not.toContain(NEW_SECRET);
    expect(events).not.toContain(NEW_SECRET.slice(-4));
    expect(events).not.toContain("example.com");
  });
});

describe("RotateUpstreamCredential: auth type none", () => {
  it("seals nothing, adds no row, retires the old version and clears the hint", async () => {
    const { rotate, input, seedRemote, sealer, store } = setup();
    const id = await seedRemote();

    const result = await rotate.execute(
      input(id, { authType: AuthTypes.NONE, credential: undefined }),
    );

    expect(sealer.sealedWhileTransactionOpen).toStrictEqual([]);
    expect(
      store.credentials.map((stored) => [stored.metadata.version, stored.metadata.isCurrent]),
    ).toStrictEqual([[1, false]]);
    expect(result.authType).toBe(AuthTypes.NONE);
    expect(result.credentialVersion).toBeNull();
    expect(result.credentialHint).toBeNull();
    expect(store.upstreams.get(id)?.version).toBe(2);
  });

  it("binds latest + 1 when rotating back to bearer, since retired versions still exist", async () => {
    const { rotate, input, seedRemote, sealer, store } = setup();
    const id = await seedRemote();
    await rotate.execute(input(id, { authType: AuthTypes.NONE, credential: undefined }));

    const result = await rotate.execute(input(id));

    expect(sealer.bindings.map((binding) => binding.version)).toStrictEqual([2]);
    expect(result.credentialVersion).toBe(2);
    expect(store.credentials.filter((stored) => stored.metadata.isCurrent)).toHaveLength(1);
  });
});

describe("RotateUpstreamCredential: publication request", () => {
  it("requests one upstream_changed publication and puts its version in the event", async () => {
    const { rotate, input, seedRemote, store } = setup();
    const id = await seedRemote();
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await rotate.execute(input(id));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.UPSTREAM_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("rolls the rotation back and records no event when the publication request fails", async () => {
    const { rotate, input, seedRemote, transaction, store, observe } = setup();
    const id = await seedRemote();
    const before = observe(id);
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(rotate.execute(input(id))).rejects.toThrow("publication down");

    expect(observe(id)).toBe(before);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
