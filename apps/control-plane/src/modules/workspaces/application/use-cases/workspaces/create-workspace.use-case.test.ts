import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { recordCalls } from "../../../../../../test/fakes/shared/services/call-recorder.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type {
  INewWorkspaceRepositories,
  IWorkspacesTransaction,
} from "../../ports/services/workspaces-transaction.port.ts";
import { CreateWorkspaceUseCase } from "./create-workspace.use-case.ts";
import type { ICreateWorkspace } from "../../ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import type { ICreateWorkspaceInput } from "../../ports/use-cases/workspaces/create-workspace.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const IP = "198.51.100.9";
const SLUG = "acme-prod";
const NAME = "Acme Production";
const WORKSPACES_PER_USER = 3;
const SCOPE = "POST /workspaces";
const IDEMPOTENCY_KEY = "key-0001";
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const OTHER_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");

function hashOf(byte: number): Uint8Array {
  return new Uint8Array(32).fill(byte);
}

function setup(workspacesPerUser: number = WORKSPACES_PER_USER) {
  const store = new InMemoryWorkspacesStore();
  const transaction = new InMemoryWorkspacesTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const settings = { workspacesPerUser };
  const createWorkspace = new CreateWorkspaceUseCase({ transaction, ids, clock, settings });

  function input(overrides: Partial<ICreateWorkspaceInput> = {}): ICreateWorkspaceInput {
    return { userId: USER_ID, slug: SLUG, name: NAME, ip: IP, ...overrides };
  }

  function loggedCreateWorkspace(log: string[]): ICreateWorkspace {
    const loggedTransaction: IWorkspacesTransaction = {
      asUser: (userId, work) => {
        log.push("transaction.asUser");
        return transaction.asUser(userId, work);
      },
      asWorkspace: (scope, work) => {
        log.push("transaction.asWorkspace");
        return transaction.asWorkspace(scope, work);
      },
      asInviteToken: (userId, tokenHash, work) => {
        log.push("transaction.asInviteToken");
        return transaction.asInviteToken(userId, tokenHash, work);
      },
      asInviteTokenHolder: (tokenHash, work) => {
        log.push("transaction.asInviteTokenHolder");
        return transaction.asInviteTokenHolder(tokenHash, work);
      },
      withinInviteSignUp: (userId, tokenHash, work) => {
        log.push("transaction.withinInviteSignUp");
        return transaction.withinInviteSignUp(userId, tokenHash, work);
      },
      asNewWorkspace: (workspaceId, userId, work) => {
        log.push("transaction.asNewWorkspace");
        return transaction.asNewWorkspace(
          workspaceId,
          userId,
          (repositories: INewWorkspaceRepositories) =>
            work({
              workspaces: recordCalls(repositories.workspaces, "workspaces", log),
              memberships: recordCalls(repositories.memberships, "memberships", log),
              configChanges: recordCalls(repositories.configChanges, "configChanges", log),
              idempotencyKeys: recordCalls(repositories.idempotencyKeys, "idempotencyKeys", log),
            }),
        );
      },
    };
    return new CreateWorkspaceUseCase({
      transaction: loggedTransaction,
      ids: recordCalls(ids, "ids", log),
      clock,
      settings,
    });
  }

  function failingOnceCreateWorkspace(): ICreateWorkspace {
    let failed = false;
    const flakyTransaction: IWorkspacesTransaction = {
      asUser: (userId, work) => transaction.asUser(userId, work),
      asWorkspace: (scope, work) => transaction.asWorkspace(scope, work),
      asInviteToken: (userId, tokenHash, work) =>
        transaction.asInviteToken(userId, tokenHash, work),
      asInviteTokenHolder: (tokenHash, work) => transaction.asInviteTokenHolder(tokenHash, work),
      withinInviteSignUp: (userId, tokenHash, work) =>
        transaction.withinInviteSignUp(userId, tokenHash, work),
      asNewWorkspace: (workspaceId, userId, work) =>
        transaction.asNewWorkspace(workspaceId, userId, (repositories) =>
          work({
            ...repositories,
            configChanges: {
              record: (change) => {
                if (!failed) {
                  failed = true;
                  return Promise.reject(new Error("outbox unavailable"));
                }
                return repositories.configChanges.record(change);
              },
            },
          }),
        ),
    };
    return new CreateWorkspaceUseCase({ transaction: flakyTransaction, ids, clock, settings });
  }

  async function failureOf(request: ICreateWorkspaceInput): Promise<DomainError> {
    try {
      await createWorkspace.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected CreateWorkspace to fail");
  }

  function countTransactions(): { opened: () => number } {
    let opened = 0;
    const original = transaction.asNewWorkspace.bind(transaction);
    transaction.asNewWorkspace = (workspaceId, userId, work) => {
      opened += 1;
      return original(workspaceId, userId, work);
    };
    return { opened: () => opened };
  }

  return {
    store,
    transaction,
    clock,
    ids,
    createWorkspace,
    input,
    loggedCreateWorkspace,
    failingOnceCreateWorkspace,
    failureOf,
    countTransactions,
  };
}

describe("CreateWorkspace", () => {
  it.each([
    ["slug", { slug: "No" }],
    ["slug with upper case", { slug: "Acme-Prod" }],
    ["name", { name: "   " }],
    ["name with a control character", { name: "Acme\nProd" }],
    ["time zone", { timeZone: "Mars/Olympus_Mons" }],
  ])("rejects an invalid %s before any write", async (_label, overrides) => {
    const { store, ids, input, failureOf, countTransactions } = setup();
    const transactions = countTransactions();

    const error = await failureOf(input(overrides));

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(store.isEmpty()).toBe(true);
    expect(transactions.opened()).toBe(0);
    expect(ids.issued).toEqual([]);
  });

  it("fails with VF_CONFLICT when the slug is taken, and writes nothing", async () => {
    const { store, createWorkspace, input, failureOf } = setup();
    await createWorkspace.execute(input({ userId: OTHER_USER_ID }));
    const before = store.snapshot();

    const error = await failureOf(input({ name: "Another Name" }));

    expect(error.code).toBe("VF_CONFLICT");
    expect(store.snapshot()).toEqual(before);
  });

  it("fails with VF_RATE_LIMITED past the per-user workspace cap", async () => {
    const { store, createWorkspace, input, failureOf } = setup(2);

    await createWorkspace.execute(input({ slug: "acme-one" }));
    await createWorkspace.execute(input({ slug: "acme-two" }));
    const before = store.snapshot();

    const error = await failureOf(input({ slug: "acme-three" }));

    expect(error.code).toBe("VF_RATE_LIMITED");
    expect(store.snapshot()).toEqual(before);
  });

  it("counts the cap per user, so another user is not limited", async () => {
    const { createWorkspace, input } = setup(1);
    await createWorkspace.execute(input({ slug: "acme-one" }));

    const result = await createWorkspace.execute(
      input({ slug: "acme-two", userId: OTHER_USER_ID }),
    );

    expect(result.slug).toBe("acme-two");
  });

  it("creates the workspace, the owner membership and the event in one transaction", async () => {
    const { store, ids, transaction, loggedCreateWorkspace, input } = setup();
    const log: string[] = [];

    const result = await loggedCreateWorkspace(log).execute(input());

    const [workspaceUuid] = ids.issued;
    expect(workspaceUuid).toBeDefined();
    expect(log.filter((entry) => entry !== "ids.newId")).toEqual([
      "transaction.asNewWorkspace",
      "workspaces.countCreatedBy",
      "workspaces.add",
      "memberships.add",
      "configChanges.record",
    ]);
    expect(log[0]).toBe("ids.newId");
    expect(transaction.newWorkspacesSeen).toHaveLength(1);
    expect(transaction.newWorkspacesSeen[0]?.[0].value).toBe(workspaceUuid);
    expect(transaction.newWorkspacesSeen[0]?.[1].equals(USER_ID)).toBe(true);
    expect(transaction.isOpen).toBe(false);

    expect(store.workspaces.size).toBe(1);
    expect(store.memberships.size).toBe(1);
    const [membership] = [...store.memberships.values()];
    expect(membership?.role.value).toBe("owner");
    expect(membership?.userId.equals(USER_ID)).toBe(true);
    expect(membership?.workspaceId.value).toBe(workspaceUuid);
    expect(membership?.id.value).toBe(ids.issued[1]);

    expect(store.configChanges).toHaveLength(1);
    const [event] = store.configChanges;
    expect(event?.workspaceId.value).toBe(workspaceUuid);
    expect(event?.eventType).toBe("workspace.created");
    expect(event?.entityType).toBe("workspace");
    expect(event?.entityId).toBe(workspaceUuid);
    expect(event?.actorUserId?.equals(USER_ID)).toBe(true);
    expect(event?.actorIp).toBe(IP);
    expect(event?.changedFields).toEqual(["slug", "name", "time_zone"]);
    expect(event?.summary).toBe("Workspace created.");
    expect(event?.occurredAt).toEqual(T0);
    const eventText = JSON.stringify(event);
    expect(eventText).not.toContain(SLUG);
    expect(eventText).not.toContain(NAME);

    expect(result).toEqual({
      id: workspaceUuid,
      slug: SLUG,
      name: NAME,
      timeZone: "UTC",
      status: "active",
      failModeWriteTools: "closed",
      failModeReadTools: "closed",
      auditRetentionClass: "1y",
      dailyBudgetMicros: null,
      restoreLlmReplies: true,
      configVersion: 0,
      createdAt: T0.toISOString(),
      version: 1,
      myRole: "owner",
    });
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it("uses the given time zone", async () => {
    const { createWorkspace, input } = setup();

    const result = await createWorkspace.execute(input({ timeZone: "Europe/Berlin" }));

    expect(result.timeZone).toBe("Europe/Berlin");
  });

  it("claims the key first and completes it last when an Idempotency-Key is given", async () => {
    const { store, loggedCreateWorkspace, input } = setup();
    const log: string[] = [];

    const result = await loggedCreateWorkspace(log).execute(
      input({ idempotency: { key: IDEMPOTENCY_KEY, requestHash: hashOf(1) } }),
    );

    expect(log.filter((entry) => entry !== "ids.newId")).toEqual([
      "transaction.asNewWorkspace",
      "idempotencyKeys.claim",
      "workspaces.countCreatedBy",
      "workspaces.add",
      "memberships.add",
      "configChanges.record",
      "idempotencyKeys.complete",
    ]);
    const stored = [...store.idempotencyKeys.values()];
    expect(stored).toHaveLength(1);
    expect(stored[0]?.scope).toBe(SCOPE);
    expect(stored[0]?.key).toBe(IDEMPOTENCY_KEY);
    expect(stored[0]?.userId).toBe(USER_ID.value);
    expect(stored[0]?.resultJson).toBe(JSON.stringify(result));
  });

  it("with a repeated Idempotency-Key and the same body returns the first result and writes nothing", async () => {
    const { store, transaction, createWorkspace, input } = setup();
    const request = input({ idempotency: { key: IDEMPOTENCY_KEY, requestHash: hashOf(1) } });
    const first = await createWorkspace.execute(request);
    const before = store.snapshot();
    let counted = 0;
    const originalCount = transaction.repositories.workspaces.countCreatedBy.bind(
      transaction.repositories.workspaces,
    );
    transaction.repositories.workspaces.countCreatedBy = (userId) => {
      counted += 1;
      return originalCount(userId);
    };

    const second = await createWorkspace.execute(request);

    expect(second).toEqual(first);
    expect(store.snapshot()).toEqual(before);
    expect(counted).toBe(0);
  });

  it("with a repeated Idempotency-Key and a different body fails with VF_CONFLICT and writes nothing", async () => {
    const { store, createWorkspace, input, failureOf } = setup();
    await createWorkspace.execute(
      input({ idempotency: { key: IDEMPOTENCY_KEY, requestHash: hashOf(1) } }),
    );
    const before = store.snapshot();

    const error = await failureOf(
      input({
        slug: "acme-other",
        idempotency: { key: IDEMPOTENCY_KEY, requestHash: hashOf(2) },
      }),
    );

    expect(error.code).toBe("VF_CONFLICT");
    expect(store.snapshot()).toEqual(before);
  });

  it("treats the same key from another user as a different key", async () => {
    const { store, createWorkspace, input } = setup();
    const idempotency = { key: IDEMPOTENCY_KEY, requestHash: hashOf(1) };
    const first = await createWorkspace.execute(input({ idempotency }));

    const second = await createWorkspace.execute(
      input({ userId: OTHER_USER_ID, slug: "acme-other", idempotency }),
    );

    expect(second.id).not.toBe(first.id);
    expect(second.slug).toBe("acme-other");
    expect(store.workspaces.size).toBe(2);
    expect(store.idempotencyKeys.size).toBe(2);
  });

  it("a failed request leaves no key behind, so a retry runs again", async () => {
    const { store, failingOnceCreateWorkspace, input } = setup();
    const useCase = failingOnceCreateWorkspace();
    const request = input({ idempotency: { key: IDEMPOTENCY_KEY, requestHash: hashOf(1) } });

    await expect(useCase.execute(request)).rejects.toThrow("outbox unavailable");
    expect(store.isEmpty()).toBe(true);

    const result = await useCase.execute(request);

    expect(result.slug).toBe(SLUG);
    expect(store.workspaces.size).toBe(1);
    expect(store.memberships.size).toBe(1);
    expect(store.configChanges).toHaveLength(1);
    expect(store.idempotencyKeys.size).toBe(1);
  });

  it("rolls the workspace back when the membership cannot be saved", async () => {
    const { store, transaction, createWorkspace, input } = setup();
    transaction.repositories.memberships.failWith(new Error("database unavailable"));

    await expect(createWorkspace.execute(input())).rejects.toThrow("database unavailable");

    expect(store.isEmpty()).toBe(true);
  });

  it("fails closed with VF_INTERNAL when a replayed result has the wrong shape", async () => {
    const { store, transaction, input, failureOf } = setup();
    transaction.repositories.idempotencyKeys.seedCompleted(
      { userId: USER_ID, scope: SCOPE, key: IDEMPOTENCY_KEY, requestHash: hashOf(1) },
      { id: 42, slug: SLUG },
    );
    const before = store.snapshot();

    const error = await failureOf(
      input({ idempotency: { key: IDEMPOTENCY_KEY, requestHash: hashOf(1) } }),
    );

    expect(error.code).toBe("VF_INTERNAL");
    expect(store.snapshot()).toEqual(before);
  });
});
