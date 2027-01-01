import { ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { aRuleInput } from "../../../../../test/builders/policy-draft.builder.ts";
import { InMemoryPoliciesStore } from "../../../../../test/fakes/policies/repositories/in-memory-policies-store.ts";
import { InMemoryPoliciesTransaction } from "../../../../../test/fakes/policies/services/in-memory-policies-transaction.ts";
import { rejectionOf } from "../../../../../test/unit/domain-failure.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { PolicyStatuses } from "../../domain/enums/policy-status.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { GetDraftUseCase } from "./get-draft.use-case.ts";

const T0 = new Date("2026-12-31T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

const INPUT = { workspaceId: WORKSPACE_ID, userId: USER_ID };
const SEED = { workspaceId: WORKSPACE_ID, createdBy: USER_ID, at: T0 };

function setup() {
  const store = new InMemoryPoliciesStore();
  const transaction = new InMemoryPoliciesTransaction(store);
  const getDraft = new GetDraftUseCase({ transaction });
  return { store, transaction, getDraft };
}

describe("GetDraft", () => {
  it("answers draftNotFound when the workspace has no draft", async () => {
    const { getDraft, store } = setup();
    store.seedVersion({ ...SEED, versionNo: 1, status: PolicyStatuses.PUBLISHED });
    store.seedVersion({ ...SEED, versionNo: 2, status: PolicyStatuses.DISCARDED });

    const error = await rejectionOf(getDraft.execute(INPUT));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
  });

  it("answers draftNotFound for another workspace's draft", async () => {
    const { getDraft, store } = setup();
    store.seedVersion({
      ...SEED,
      workspaceId: OTHER_WORKSPACE_ID,
      versionNo: 1,
      status: PolicyStatuses.DRAFT,
      rules: [aRuleInput()],
    });

    const error = await rejectionOf(getDraft.execute(INPUT));

    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
  });

  it("returns the draft with its rules by priority, then key, writing nothing", async () => {
    const { getDraft, store, transaction } = setup();
    const draft = store.seedVersion({
      ...SEED,
      versionNo: 4,
      status: PolicyStatuses.DRAFT,
      rules: [
        aRuleInput({ ruleKey: "bb", priority: 5 }),
        aRuleInput({ ruleKey: "cc", priority: 1 }),
        aRuleInput({ ruleKey: "aa", priority: 5 }),
      ],
    });

    const result = await getDraft.execute(INPUT);

    expect(result).toMatchObject({
      id: draft.id.value,
      versionNo: 4,
      status: PolicyStatuses.DRAFT,
      version: 1,
      basedOnVersionNo: null,
      validatedAt: null,
      createdAt: T0,
      updatedAt: T0,
    });
    expect(result.rules.map((rule) => rule.ruleKey)).toEqual(["cc", "aa", "bb"]);
    expect(store.calls).not.toContain("versions.updateDraft");
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
  });
});
