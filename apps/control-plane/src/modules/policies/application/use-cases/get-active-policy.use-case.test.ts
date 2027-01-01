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
import { GetActivePolicyUseCase } from "./get-active-policy.use-case.ts";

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
  return { store, transaction, useCase: new GetActivePolicyUseCase({ transaction }) };
}

describe("GetActivePolicy", () => {
  it("answers noActivePolicy while there is only a draft", async () => {
    const { store, useCase } = setup();
    store.seedVersion({ ...SEED, versionNo: 1, status: PolicyStatuses.DRAFT });

    const error = await rejectionOf(useCase.execute(INPUT));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(PoliciesErrors.noActivePolicy().message);
  });

  it("answers noActivePolicy when only another workspace published", async () => {
    const { store, useCase } = setup();
    store.seedVersion({
      ...SEED,
      workspaceId: OTHER_WORKSPACE_ID,
      versionNo: 1,
      status: PolicyStatuses.PUBLISHED,
    });

    const error = await rejectionOf(useCase.execute(INPUT));

    expect(error.message).toBe(PoliciesErrors.noActivePolicy().message);
  });

  it("returns the active version, not an older one or the draft, with its rules in order", async () => {
    const { store, transaction, useCase } = setup();
    store.seedVersion({ ...SEED, versionNo: 1, status: PolicyStatuses.SUPERSEDED });
    store.seedVersion({ ...SEED, versionNo: 2, status: PolicyStatuses.PUBLISHED, rules: RULES });
    store.seedVersion({ ...SEED, versionNo: 3, status: PolicyStatuses.DRAFT });

    const result = await useCase.execute(INPUT);

    expect(result).toMatchObject({ versionNo: 2, status: PolicyStatuses.PUBLISHED });
    expect(result.rules.map((rule) => rule.ruleKey)).toEqual(["first", "second"]);
    expect(transaction.workspacesSeen).toEqual([INPUT]);
  });
});
