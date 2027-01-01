import { decodeConfigChanged } from "@vetoflux/events";
import { ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { CreateDraftUseCase } from "../../../src/modules/policies/application/use-cases/create-draft.use-case.ts";
import { PublishDraftUseCase } from "../../../src/modules/policies/application/use-cases/publish-draft.use-case.ts";
import { UpdateDraftUseCase } from "../../../src/modules/policies/application/use-cases/update-draft.use-case.ts";
import { PolicyStatuses } from "../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { PolicyVersionId } from "../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import { PrismaPoliciesTransaction } from "../../../src/modules/policies/infrastructure/services/prisma/prisma-policies-transaction.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aRuleInput } from "../../builders/policy-draft.builder.ts";
import { RecordingPublicationReporter } from "../../fakes/policies/services/recording-publication-reporter.ts";
import { FixedClock } from "../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../fakes/shared/services/sequential-id-generator.ts";
import { rejectionOf } from "../../unit/domain-failure.ts";
import { requireUrl, USER_A, WORKSPACE_A } from "../upstreams/upstreams-seed.ts";
import {
  NOW,
  SCOPE_A,
  seedPolicyTenants,
  storeBundle,
  untilAppWaitsForLock,
} from "./policies-seed.ts";

const NOTE = "Private reason for the change";

describe("policy publish races", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let transaction: PrismaPoliciesTransaction;
  let createDraft: CreateDraftUseCase;
  let updateDraft: UpdateDraftUseCase;
  let publishDraft: PublishDraftUseCase;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    const app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 6 });
    clients.push(admin, app);
    const ids = new SequentialIdGenerator();
    const clock = new FixedClock(NOW);
    transaction = new PrismaPoliciesTransaction(app, { newId: () => ids.newId() });
    createDraft = new CreateDraftUseCase({ transaction, ids, clock });
    updateDraft = new UpdateDraftUseCase({ transaction, ids, clock });
    publishDraft = new PublishDraftUseCase({
      transaction,
      reporter: new RecordingPublicationReporter(),
      clock,
    });
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedPolicyTenants(admin);
  });

  const create = () => createDraft.execute({ ...SCOPE_A, ip: null });
  const updateTo = (version: number, ruleKey: string) =>
    updateDraft.execute({ ...SCOPE_A, version, rules: [aRuleInput({ ruleKey })] });
  const publish = (version: number) =>
    publishDraft.execute({
      ...SCOPE_A,
      ip: "203.0.113.7",
      requestId: "request-1",
      version,
      changeNote: NOTE,
    });

  /** A draft with this one rule and a stored bundle. */
  async function validatedDraft(ruleKey: string): Promise<{ id: string; version: number }> {
    const { id, version } = await create();
    const edited = await updateTo(version, ruleKey);
    await storeBundle(admin, PolicyVersionId.create(id));
    return { id, version: edited.version };
  }

  async function state() {
    const versions = await admin.policyVersion.findMany({
      orderBy: { versionNo: "asc" },
      select: { versionNo: true, status: true },
    });
    const { activePolicyVersionId, configVersion } = await admin.workspace.findUniqueOrThrow({
      where: { id: WORKSPACE_A },
    });
    const events = await admin.$queryRaw<{ payload: Uint8Array }[]>`
      SELECT payload FROM outbox_events WHERE event_type = 'policy.published' ORDER BY seq`;
    return {
      statuses: versions.map((version) => version.status),
      activeId: activePolicyVersionId,
      configVersion,
      publications: await admin.configPublication.count({ where: { workspaceId: WORKSPACE_A } }),
      events: events.map(({ payload }) => decodeConfigChanged(new Uint8Array(payload))),
    };
  }

  it("publishing replaces the active policy and writes one event without rule text", async () => {
    await validatedDraft("old-rule");
    await publish(2);
    const before = await state();
    const { id, version } = await validatedDraft("new-rule");

    const result = await publish(version);

    expect(result).toMatchObject({ id, versionNo: 2, status: PolicyStatuses.PUBLISHED });
    const after = await state();
    expect(after).toMatchObject({
      statuses: [PolicyStatuses.SUPERSEDED, PolicyStatuses.PUBLISHED],
      activeId: id,
      configVersion: before.configVersion + 1n,
      publications: 2,
    });
    expect(after.events[1]).toEqual({
      changeType: "policy.published",
      entityType: "policy",
      entityId: id,
      entityNameAtEvent: "v2",
      actorUserId: USER_A,
      actorIp: "203.0.113.7",
      changedFields: [],
      summary: "Policy published.",
      configVersion: after.configVersion,
      policyVersionNo: 2,
    });
  });

  it("two publishes at once: one wins, one gets 404, one config version is used", async () => {
    await validatedDraft("only-rule");
    const before = await state();

    // Holds the workspace row, so the first publish cannot end before the second one waits too.
    let both: Promise<PromiseSettledResult<unknown>[]> = Promise.resolve([]);
    await admin.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM workspaces WHERE id = ${WORKSPACE_A}::uuid
        FOR NO KEY UPDATE`;
      both = Promise.allSettled([publish(2), publish(2)]);
      await untilAppWaitsForLock(admin, 2);
    });
    const outcomes = await both;

    const refused = outcomes.filter((outcome) => outcome.status === "rejected");
    expect(refused.map(({ reason }) => reason as unknown)).toMatchObject([
      { code: ErrorCodes.NOT_FOUND },
    ]);
    const after = await state();
    expect(after.configVersion).toBe(before.configVersion + 1n);
    expect(after.publications).toBe(1);
    expect(after.events).toHaveLength(1);
  });

  it("a publish with a discarded draft's version never publishes the next draft", async () => {
    const reviewed = await validatedDraft("reviewed");
    await transaction.asWorkspace(SCOPE_A, async ({ versions }) => {
      const draft = await versions.findDraftForUpdate(SCOPE_A.workspaceId);
      draft?.discard(NOW);
      if (draft !== null) {
        await versions.updateDraft(draft);
      }
    });
    await validatedDraft("never-seen");

    expect(await rejectionOf(publish(reviewed.version))).toMatchObject({
      code: ErrorCodes.VERSION_CONFLICT,
    });
    expect(await state()).toMatchObject({ activeId: null, publications: 0, events: [] });
  });

  it("a publish that waited for a discard finds no draft", async () => {
    await validatedDraft("only-rule");

    let second: Promise<unknown> = Promise.resolve();
    await transaction.asWorkspace(SCOPE_A, async ({ versions }) => {
      const draft = await versions.findDraftForUpdate(SCOPE_A.workspaceId);
      second = rejectionOf(publish(2));
      await untilAppWaitsForLock(admin);
      if (draft !== null) {
        draft.discard(NOW);
        await versions.updateDraft(draft);
      }
    });

    expect(await second).toMatchObject({ code: ErrorCodes.NOT_FOUND });
    expect(await state()).toMatchObject({ activeId: null, publications: 0, events: [] });
  });

  it("a publish that waited for an edit gets VF_VERSION_CONFLICT", async () => {
    await validatedDraft("only-rule");

    let second: Promise<unknown> = Promise.resolve();
    await transaction.asWorkspace(SCOPE_A, async ({ versions }) => {
      const draft = await versions.findDraftForUpdate(SCOPE_A.workspaceId);
      second = rejectionOf(publish(2));
      await untilAppWaitsForLock(admin);
      if (draft !== null) {
        draft.recordEdit(NOW);
        await versions.updateDraft(draft);
      }
    });

    expect(await second).toMatchObject({ code: ErrorCodes.VERSION_CONFLICT });
    expect(await state()).toMatchObject({
      statuses: [PolicyStatuses.DRAFT],
      activeId: null,
      publications: 0,
      events: [],
    });
  });

  it("create draft during a publish copies the new version, not the old one", async () => {
    await validatedDraft("old-rule");
    await publish(2);
    const next = await validatedDraft("new-rule");

    // Holds the workspace row, so the publish stops after it has replaced the version rows.
    let publishing: Promise<unknown> = Promise.resolve();
    let creating: ReturnType<typeof create> | undefined;
    await admin.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM workspaces WHERE id = ${WORKSPACE_A}::uuid
        FOR NO KEY UPDATE`;
      publishing = publish(next.version);
      await untilAppWaitsForLock(admin);
      creating = create();
      await untilAppWaitsForLock(admin, 2);
    });

    await publishing;
    const draft = await creating;
    expect(draft).toMatchObject({ versionNo: 3, basedOnVersionNo: 2 });
    expect(draft?.rules.map((rule) => rule.ruleKey)).toEqual(["new-rule"]);
  });

  it("a failure in the last write leaves the old policy active and writes no event", async () => {
    const { id: oldId } = await validatedDraft("old-rule");
    await publish(2);
    const before = await state();
    const { version } = await validatedDraft("new-rule");
    const failing = new PublishDraftUseCase({
      transaction: {
        asWorkspace: (scope, work) =>
          transaction.asWorkspace(scope, (repositories) =>
            work({
              ...repositories,
              configChanges: { record: () => Promise.reject(new Error("outbox down")) },
            }),
          ),
      },
      reporter: new RecordingPublicationReporter(),
      clock: new FixedClock(NOW),
    });

    await expect(
      failing.execute({ ...SCOPE_A, ip: null, requestId: "r", version, changeNote: NOTE }),
    ).rejects.toThrow("outbox down");

    expect(await state()).toEqual({
      ...before,
      activeId: oldId,
      statuses: [PolicyStatuses.PUBLISHED, PolicyStatuses.DRAFT],
    });
  });
});
