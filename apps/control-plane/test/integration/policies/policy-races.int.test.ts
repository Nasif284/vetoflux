import { ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { CreateDraftUseCase } from "../../../src/modules/policies/application/use-cases/create-draft.use-case.ts";
import { DiscardDraftUseCase } from "../../../src/modules/policies/application/use-cases/discard-draft.use-case.ts";
import { GetDraftUseCase } from "../../../src/modules/policies/application/use-cases/get-draft.use-case.ts";
import { UpdateDraftUseCase } from "../../../src/modules/policies/application/use-cases/update-draft.use-case.ts";
import { PolicyVersionId } from "../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import { PrismaPoliciesTransaction } from "../../../src/modules/policies/infrastructure/services/prisma/prisma-policies-transaction.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aRuleInput } from "../../builders/policy-draft.builder.ts";
import { FixedClock } from "../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../fakes/shared/services/sequential-id-generator.ts";
import { rejectionOf } from "../../unit/domain-failure.ts";
import { requireUrl, WORKSPACE_A } from "../upstreams/upstreams-seed.ts";
import {
  NOW,
  publishDraft,
  SCOPE_A,
  seedPolicyTenants,
  storeBundle,
  untilAppWaitsForLock,
} from "./policies-seed.ts";

describe("policy draft races", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let transaction: PrismaPoliciesTransaction;
  let createDraft: CreateDraftUseCase;
  let updateDraft: UpdateDraftUseCase;
  let discardDraft: DiscardDraftUseCase;
  let getDraft: GetDraftUseCase;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    const app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 6 });
    clients.push(admin, app);
    const ids = new SequentialIdGenerator();
    const clock = new FixedClock(NOW);
    transaction = new PrismaPoliciesTransaction(app, { newId: () => ids.newId() });
    createDraft = new CreateDraftUseCase({ transaction, ids, clock });
    updateDraft = new UpdateDraftUseCase({ transaction, ids, clock });
    discardDraft = new DiscardDraftUseCase({ transaction, clock });
    getDraft = new GetDraftUseCase({ transaction });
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

  async function eventTypes(): Promise<string[]> {
    const rows = await admin.$queryRaw<{ eventType: string }[]>`
      SELECT event_type AS "eventType" FROM outbox_events ORDER BY seq`;
    return rows.map((row) => row.eventType);
  }

  it("two creates at once give one draft, one VF_DRAFT_EXISTS and no event from the loser", async () => {
    let second: Promise<unknown> = Promise.resolve();
    await transaction.asWorkspace(SCOPE_A, async ({ versions }) => {
      await versions.insertDraft({
        id: PolicyVersionId.create("0190a1b2-0000-7000-8000-000000000777"),
        workspaceId: SCOPE_A.workspaceId,
        createdBy: SCOPE_A.userId,
        now: NOW,
      });
      second = rejectionOf(create());
      await untilAppWaitsForLock(admin);
    });

    expect(await second).toMatchObject({ code: ErrorCodes.DRAFT_EXISTS });
    expect(await admin.policyVersion.count()).toBe(1);
    expect(await eventTypes()).toEqual([]);
  });

  it("many creates at once leave exactly one draft", async () => {
    const outcomes = await Promise.allSettled(Array.from({ length: 6 }, create));

    const refused = outcomes.filter((outcome) => outcome.status === "rejected");
    expect(refused).toHaveLength(5);
    for (const { reason } of refused) {
      expect(reason).toMatchObject({ code: ErrorCodes.DRAFT_EXISTS });
    }
    expect(await admin.policyVersion.count()).toBe(1);
    expect(await eventTypes()).toEqual(["policy.draft_created"]);
  });

  it("a create during a publish copies the version that the publish made active", async () => {
    const first = await create();
    await updateTo(1, "old-rule");
    await publishDraft(admin, WORKSPACE_A, PolicyVersionId.create(first.id));
    const next = await create();
    await updateTo(next.version, "new-rule");

    let created: ReturnType<typeof create> | undefined;
    await admin.$transaction(async (tx) => {
      await publishDraft(tx, WORKSPACE_A, PolicyVersionId.create(next.id));
      created = create();
      await untilAppWaitsForLock(admin);
    });

    const draft = await created;
    expect(draft?.basedOnVersionNo).toBe(2);
    expect(draft?.versionNo).toBe(3);
    expect(draft?.rules.map((rule) => rule.ruleKey)).toEqual(["new-rule"]);
  });

  it("two updates of the same version: the later one gets VF_VERSION_CONFLICT", async () => {
    await create();

    let second: Promise<unknown> = Promise.resolve();
    await transaction.asWorkspace(SCOPE_A, async ({ versions }) => {
      const draft = await versions.findDraftForUpdate(SCOPE_A.workspaceId);
      second = rejectionOf(updateTo(1, "too-late"));
      await untilAppWaitsForLock(admin);
      if (draft !== null) {
        draft.recordEdit(NOW);
        await versions.updateDraft(draft);
      }
    });

    expect(await second).toMatchObject({ code: ErrorCodes.VERSION_CONFLICT });
    const stored = await getDraft.execute(SCOPE_A);
    expect(stored).toMatchObject({ version: 2, rules: [] });
  });

  it("an update that waited for a discard finds no draft", async () => {
    await create();

    let second: Promise<unknown> = Promise.resolve();
    await transaction.asWorkspace(SCOPE_A, async ({ versions }) => {
      const draft = await versions.findDraftForUpdate(SCOPE_A.workspaceId);
      second = rejectionOf(updateTo(1, "too-late"));
      await untilAppWaitsForLock(admin);
      if (draft !== null) {
        draft.discard(NOW);
        await versions.updateDraft(draft);
      }
    });

    expect(await second).toMatchObject({ code: ErrorCodes.NOT_FOUND });
  });

  it("a save with a discarded draft's version never reaches the next draft", async () => {
    await create();
    await updateTo(1, "old-draft");
    await discardDraft.execute({ ...SCOPE_A, ip: null });
    await create();

    for (const version of [1, 2]) {
      expect(await rejectionOf(updateTo(version, "stale"))).toMatchObject({
        code: ErrorCodes.VERSION_CONFLICT,
      });
    }
    expect(await getDraft.execute(SCOPE_A)).toMatchObject({ versionNo: 2, rules: [] });
  });

  it("an edit of a validated draft removes its bundle and replaces its rules", async () => {
    const { id } = await create();
    await updateTo(1, "first-rule");
    await storeBundle(admin, PolicyVersionId.create(id));

    const updated = await updateTo(2, "second-rule");

    expect(updated).toMatchObject({ version: 3, validatedAt: null });
    const rows = await admin.$queryRaw<{ bundle: Uint8Array | null; ruleKey: string }[]>`
      SELECT v.compiled_bundle AS bundle, r.rule_key AS "ruleKey"
      FROM policy_versions v JOIN policy_rules r ON r.policy_version_id = v.id`;
    expect(rows).toEqual([{ bundle: null, ruleKey: "second-rule" }]);
  });

  it("a discarded draft keeps its rules, and the next draft gets the next number", async () => {
    await create();
    await updateTo(1, "kept-rule");

    await discardDraft.execute({ ...SCOPE_A, ip: null });
    const next = await create();

    expect(next).toMatchObject({ versionNo: 2, version: 3, basedOnVersionNo: null, rules: [] });
    expect(await admin.policyRule.count()).toBe(1);
    expect(await eventTypes()).toEqual([
      "policy.draft_created",
      "policy.draft_discarded",
      "policy.draft_created",
    ]);
  });
});
