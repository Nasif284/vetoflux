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
import { AuthTypes } from "../../domain/enums/auth-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { UpstreamKinds } from "../../domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "../../domain/enums/upstream-transport.enum.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import type { ArchiveUpstreamInput } from "../ports/use-cases/archive-upstream.use-case.port.ts";
import { AddUpstreamUseCase } from "./add-upstream.use-case.ts";
import { ArchiveUpstreamUseCase } from "./archive-upstream.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const T1 = new Date("2026-12-20T11:00:00Z");
const IP = "198.51.100.9";
const BASE_URL = "https://mcp.example.com/v1";
const SECRET = "sk-live-super-secret-1234";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";

function setup() {
  const store = new InMemoryUpstreamsStore();
  const transaction = new InMemoryUpstreamsTransaction(store);
  const sealer = new RecordingCredentialSealer();
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const addUpstream = new AddUpstreamUseCase({ transaction, sealer, ids, clock });
  const archiveUpstream = new ArchiveUpstreamUseCase({ transaction, clock });

  async function seed(): Promise<string> {
    const result = await addUpstream.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      name: "github-mcp",
      kind: UpstreamKinds.MCP_REMOTE,
      baseUrl: BASE_URL,
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      credential: { secret: SECRET },
    });
    return result.id;
  }

  function grant(upstreamId: string, agentId: string, agentArchived: boolean): void {
    store.grants.push({
      workspaceId: WORKSPACE_ID.value,
      upstreamId,
      agentId,
      agentName: agentId,
      agentArchived,
    });
  }

  function input(upstreamId: string): ArchiveUpstreamInput {
    return { workspaceId: WORKSPACE_ID, userId: USER_ID, ip: IP, upstreamId };
  }

  return { store, transaction, clock, archiveUpstream, seed, grant, input };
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

describe("ArchiveUpstream: not found", () => {
  it("answers upstreamNotFound for a malformed id", async () => {
    const { archiveUpstream, input } = setup();

    const error = await failureOf(archiveUpstream.execute(input("nope")));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });

  it("answers upstreamNotFound for an unknown id", async () => {
    const { archiveUpstream, input } = setup();

    const error = await failureOf(archiveUpstream.execute(input(UNKNOWN_ID)));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
  });

  it("answers the same upstreamNotFound for another workspace's upstream and archives nothing", async () => {
    const { archiveUpstream, input, seed, store } = setup();
    const id = await seed();

    const error = await failureOf(
      archiveUpstream.execute({ ...input(id), workspaceId: OTHER_WORKSPACE_ID }),
    );

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(UpstreamsErrors.upstreamNotFound().message);
    expect(store.upstreams.get(id)?.isArchived()).toBe(false);
  });
});

describe("ArchiveUpstream: refusals change nothing", () => {
  it("answers VF_IN_USE while an agent has a grant, with no change and no event", async () => {
    const { archiveUpstream, input, seed, grant, store } = setup();
    const id = await seed();
    grant(id, "agent-1", false);
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const error = await failureOf(archiveUpstream.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.IN_USE);
    expect(error.message).toBe(UpstreamsErrors.upstreamInUse().message);
    expect(store.upstreams.get(id)?.isArchived()).toBe(false);
    expect(store.upstreams.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("archives an upstream whose only grants belong to archived agents", async () => {
    const { archiveUpstream, input, seed, grant, store } = setup();
    const id = await seed();
    grant(id, "agent-1", true);

    await archiveUpstream.execute(input(id));

    expect(store.upstreams.get(id)?.isArchived()).toBe(true);
  });

  it("answers VF_CONFLICT for an upstream that is already archived", async () => {
    const { archiveUpstream, input, seed, store } = setup();
    const id = await seed();
    store.upstreams.get(id)?.archive(T0, 0, USER_ID);
    const eventsBefore = store.configChanges.length;

    const error = await failureOf(archiveUpstream.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(UpstreamsErrors.upstreamArchived().message);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });

  it("rolls the archive back when recording the event fails", async () => {
    const { archiveUpstream, input, seed, transaction, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(archiveUpstream.execute(input(id))).rejects.toThrow("outbox down");

    expect(store.upstreams.get(id)?.isArchived()).toBe(false);
    expect(store.upstreams.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });
});

describe("ArchiveUpstream: success", () => {
  it("runs one scoped transaction and locks the row", async () => {
    const { archiveUpstream, input, seed, transaction } = setup();
    const id = await seed();
    transaction.workspacesSeen.length = 0;

    await archiveUpstream.execute(input(id));

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
    expect(transaction.repositories.upstreams.lockedIds).toContain(id);
  });

  it("sets archivedAt to the clock's time and bumps the version", async () => {
    const { archiveUpstream, input, seed, store, clock } = setup();
    const id = await seed();
    clock.advanceSeconds(3600);

    const result = await archiveUpstream.execute(input(id));

    expect(store.upstreams.get(id)?.archivedAt).toStrictEqual(T1);
    expect(store.upstreams.get(id)?.version).toBe(2);
    expect(result.id).toBe(id);
    expect(result.version).toBe(2);
  });

  it("keeps the credentials stored and current", async () => {
    const { archiveUpstream, input, seed, store } = setup();
    const id = await seed();

    const result = await archiveUpstream.execute(input(id));

    expect(store.credentials).toHaveLength(1);
    expect(store.credentials[0]?.metadata.isCurrent).toBe(true);
    expect(result.credentialVersion).toBe(1);
    expect(result.credentialHint).toBe(SECRET.slice(-4));
  });

  it("records upstream.archived with no changed fields and no URL or secret", async () => {
    const { archiveUpstream, input, seed, store } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;

    await archiveUpstream.execute(input(id));

    expect(store.configChanges).toHaveLength(eventsBefore + 1);
    const change = store.configChanges[eventsBefore];
    expect(change?.eventType).toBe(ConfigChangeEventTypes.UPSTREAM_ARCHIVED);
    expect(change?.entityType).toBe(ConfigChangeEntityTypes.UPSTREAM);
    expect(change?.entityId).toBe(id);
    expect(change?.entityNameAtEvent).toBe("github-mcp");
    expect(change?.actorUserId?.value).toBe(USER_ID.value);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toStrictEqual([]);
    const text = jsonText(change);
    expect(text).not.toContain("example.com");
    expect(text).not.toContain(SECRET);
  });

  it("never puts the secret or sealed bytes in the result", async () => {
    const { archiveUpstream, input, seed } = setup();
    const id = await seed();

    const result = await archiveUpstream.execute(input(id));

    const text = JSON.stringify(result);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("ciphertext");
  });
});

describe("ArchiveUpstream: publication request", () => {
  it("requests one upstream_changed publication and puts its version in the event", async () => {
    const { archiveUpstream, input, seed, store } = setup();
    const id = await seed();
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await archiveUpstream.execute(input(id));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.UPSTREAM_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("rolls the archive back and records no event when the publication request fails", async () => {
    const { archiveUpstream, input, seed, store, transaction } = setup();
    const id = await seed();
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(archiveUpstream.execute(input(id))).rejects.toThrow("publication down");

    expect(store.upstreams.get(id)?.isArchived()).toBe(false);
    expect(store.upstreams.get(id)?.version).toBe(1);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});
