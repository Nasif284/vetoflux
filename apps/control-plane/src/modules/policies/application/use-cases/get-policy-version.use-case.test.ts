import { describe, expect, it } from "vitest";
import { aRuleInput } from "../../../../../test/builders/policy-draft.builder.ts";
import { InMemoryPoliciesStore } from "../../../../../test/fakes/policies/repositories/in-memory-policies-store.ts";
import { InMemoryPoliciesTransaction } from "../../../../../test/fakes/policies/services/in-memory-policies-transaction.ts";
import { rejectionOf } from "../../../../../test/unit/domain-failure.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { POLICY_STATUS_VALUES, PolicyStatuses } from "../../domain/enums/policy-status.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { GetPolicyVersionUseCase } from "./get-policy-version.use-case.ts";

const T0 = new Date("2026-12-31T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const INPUT = { workspaceId: WORKSPACE_ID, userId: USER_ID };
const SEED = { workspaceId: WORKSPACE_ID, createdBy: USER_ID, at: T0 };
const RULES = [
  aRuleInput({ ruleKey: "second", priority: 20 }),
  aRuleInput({ ruleKey: "first", priority: 10 }),
];

function setup() {
  const store = new InMemoryPoliciesStore();
  const transaction = new InMemoryPoliciesTransaction(store);
  return { store, transaction, useCase: new GetPolicyVersionUseCase({ transaction }) };
}

describe("GetPolicyVersion", () => {
  it.each([0, -1, 1.5, Number.NaN, 2_147_483_648])(
    "answers versionNotFound for the impossible number %s without a query",
    async (versionNo) => {
      const { store, useCase } = setup();

      const error = await rejectionOf(useCase.execute({ ...INPUT, versionNo }));

      expect(error.message).toBe(PoliciesErrors.versionNotFound().message);
      expect(store.calls).toEqual([]);
    },
  );

  it("answers the same for an unknown number and for another workspace's version", async () => {
    const { store, useCase } = setup();
    store.seedVersion({
      ...SEED,
      workspaceId: OTHER_WORKSPACE_ID,
      versionNo: 7,
      status: PolicyStatuses.PUBLISHED,
    });

    const foreign = await rejectionOf(useCase.execute({ ...INPUT, versionNo: 7 }));
    const unknown = await rejectionOf(useCase.execute({ ...INPUT, versionNo: 8 }));

    expect(foreign.message).toBe(PoliciesErrors.versionNotFound().message);
    expect(unknown).toEqual(foreign);
  });

  it.each(POLICY_STATUS_VALUES)("returns a %s version with its rules in order", async (status) => {
    const { store, transaction, useCase } = setup();
    store.seedVersion({ ...SEED, versionNo: 4, status, rules: RULES });

    const result = await useCase.execute({ ...INPUT, versionNo: 4 });

    expect(result).toMatchObject({ versionNo: 4, status });
    expect(result.rules.map((rule) => rule.ruleKey)).toEqual(["first", "second"]);
    expect(transaction.workspacesSeen).toEqual([INPUT]);
  });
});
