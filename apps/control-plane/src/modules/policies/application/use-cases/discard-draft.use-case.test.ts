import { ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { aRuleInput } from "../../../../../test/builders/policy-draft.builder.ts";
import { InMemoryPoliciesStore } from "../../../../../test/fakes/policies/repositories/in-memory-policies-store.ts";
import { InMemoryPoliciesTransaction } from "../../../../../test/fakes/policies/services/in-memory-policies-transaction.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { rejectionOf } from "../../../../../test/unit/domain-failure.ts";
import { jsonText } from "../../../../../test/unit/json-text.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { PolicyStatuses } from "../../domain/enums/policy-status.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { CreateDraftUseCase } from "./create-draft.use-case.ts";
import { DiscardDraftUseCase } from "./discard-draft.use-case.ts";

const T0 = new Date("2026-12-31T10:00:00Z");
const T1 = new Date("2026-12-31T11:00:00Z");
const IP = "198.51.100.9";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

const INPUT = { workspaceId: WORKSPACE_ID, userId: USER_ID, ip: IP };

function setup(options: { withDraft: boolean } = { withDraft: true }) {
  const store = new InMemoryPoliciesStore();
  const transaction = new InMemoryPoliciesTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const discardDraft = new DiscardDraftUseCase({ transaction, clock });
  const createDraft = new CreateDraftUseCase({ transaction, ids, clock });
  const draftId = options.withDraft
    ? store.seedVersion({
        workspaceId: WORKSPACE_ID,
        versionNo: 1,
        status: PolicyStatuses.DRAFT,
        createdBy: USER_ID,
        at: T0,
        rules: [aRuleInput({ expression: 'args.customer == "acme-private"' })],
      }).id.value
    : "";
  return { store, transaction, clock, discardDraft, createDraft, draftId };
}

describe("DiscardDraft", () => {
  it("answers draftNotFound when there is no draft", async () => {
    const { discardDraft, store } = setup({ withDraft: false });

    const error = await rejectionOf(discardDraft.execute(INPUT));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
    expect(store.configChanges).toEqual([]);
  });

  it("answers draftNotFound the second time", async () => {
    const { discardDraft, store } = setup();
    await discardDraft.execute(INPUT);

    const error = await rejectionOf(discardDraft.execute(INPUT));

    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
    expect(store.configChanges).toHaveLength(1);
  });

  it("never discards another workspace's draft", async () => {
    const { discardDraft, store } = setup();

    const error = await rejectionOf(
      discardDraft.execute({ ...INPUT, workspaceId: OTHER_WORKSPACE_ID }),
    );

    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
    expect(store.draftOf(WORKSPACE_ID)?.status).toBe(PolicyStatuses.DRAFT);
    expect(store.configChanges).toEqual([]);
  });

  it("keeps the version and its rules, at the same version number", async () => {
    const { discardDraft, store, clock, draftId, transaction } = setup();
    clock.advanceSeconds(3600);

    await discardDraft.execute(INPUT);

    const stored = store.versions.get(draftId);
    expect(stored?.status).toBe(PolicyStatuses.DISCARDED);
    expect(stored?.version).toBe(1);
    expect(stored?.updatedAt).toEqual(T1);
    expect(store.rulesOf(draftId)).toHaveLength(1);
    expect(store.calls).toContain("versions.findDraftForUpdate");
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
  });

  it("records policy.draft_discarded with no rule text", async () => {
    const { discardDraft, store, draftId } = setup();

    await discardDraft.execute(INPUT);

    expect(store.configChanges).toStrictEqual([
      {
        workspaceId: WORKSPACE_ID,
        eventType: ConfigChangeEventTypes.DRAFT_DISCARDED,
        entityType: ConfigChangeEntityTypes.POLICY,
        entityId: draftId,
        entityNameAtEvent: "v1",
        actorUserId: USER_ID,
        actorIp: IP,
        changedFields: [],
        summary: "Policy draft discarded.",
        occurredAt: T0,
        configVersion: 0n,
        policyVersionNo: 1,
      },
    ]);
    expect(jsonText(store.configChanges)).not.toContain("acme-private");
  });

  it("leaves the draft in place when recording the event fails", async () => {
    const { discardDraft, store, transaction } = setup();
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    await expect(discardDraft.execute(INPUT)).rejects.toThrow("outbox down");

    expect(store.draftOf(WORKSPACE_ID)?.status).toBe(PolicyStatuses.DRAFT);
  });

  it("a discarded number is never used again", async () => {
    const { discardDraft, createDraft } = setup();
    await discardDraft.execute(INPUT);

    const next = await createDraft.execute(INPUT);

    expect(next.versionNo).toBe(2);
  });
});
