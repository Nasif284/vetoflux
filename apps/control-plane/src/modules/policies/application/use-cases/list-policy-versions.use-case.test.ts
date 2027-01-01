import { ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { aRuleInput } from "../../../../../test/builders/policy-draft.builder.ts";
import { InMemoryPoliciesStore } from "../../../../../test/fakes/policies/repositories/in-memory-policies-store.ts";
import { InMemoryPoliciesTransaction } from "../../../../../test/fakes/policies/services/in-memory-policies-transaction.ts";
import { rejectionOf } from "../../../../../test/unit/domain-failure.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { PolicyStatuses } from "../../domain/enums/policy-status.enum.ts";
import { ListPolicyVersionsUseCase } from "./list-policy-versions.use-case.ts";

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
  return { store, transaction, useCase: new ListPolicyVersionsUseCase({ transaction }) };
}

describe("ListPolicyVersions", () => {
  it.each([{ page: 0 }, { limit: 101 }])("refuses %j without a query", async (paging) => {
    const { store, useCase } = setup();

    const error = await rejectionOf(useCase.execute({ ...INPUT, ...paging }));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(store.calls).toEqual([]);
  });

  it("answers an empty page when only another workspace has versions", async () => {
    const { store, useCase } = setup();
    store.seedVersion({
      ...SEED,
      workspaceId: OTHER_WORKSPACE_ID,
      versionNo: 1,
      status: PolicyStatuses.PUBLISHED,
    });

    expect(await useCase.execute(INPUT)).toEqual({
      items: [],
      page: 1,
      limit: 50,
      totalItems: 0,
      totalPages: 0,
    });
  });

  it("lists versions in every status, newest first and by page", async () => {
    const { store, useCase } = setup();
    store.seedVersion({ ...SEED, versionNo: 1, status: PolicyStatuses.SUPERSEDED });
    store.seedVersion({ ...SEED, versionNo: 2, status: PolicyStatuses.DISCARDED });
    store.seedVersion({ ...SEED, versionNo: 3, status: PolicyStatuses.PUBLISHED });
    store.seedVersion({ ...SEED, versionNo: 4, status: PolicyStatuses.DRAFT });

    const first = await useCase.execute({ ...INPUT, limit: 3 });
    const second = await useCase.execute({ ...INPUT, limit: 3, page: 2 });

    expect(first.items.map((item) => item.versionNo)).toEqual([4, 3, 2]);
    expect(second.items.map((item) => item.versionNo)).toEqual([1]);
    expect(first).toMatchObject({ page: 1, limit: 3, totalItems: 4, totalPages: 2 });
  });

  it("names every field of a version but reads and returns no rules", async () => {
    const { store, useCase } = setup();
    const { id } = store.seedVersion({
      ...SEED,
      versionNo: 1,
      status: PolicyStatuses.PUBLISHED,
      rules: RULES,
    });

    const { items } = await useCase.execute(INPUT);

    expect(items).toStrictEqual([
      {
        id: id.value,
        versionNo: 1,
        status: PolicyStatuses.PUBLISHED,
        version: 1,
        basedOnVersionNo: null,
        changeNote: "seeded",
        validatedAt: T0,
        publishedAt: T0,
        publishedBy: USER_ID.value,
        createdAt: T0,
        updatedAt: T0,
      },
    ]);
    expect(store.calls).toEqual(["versions.listPage"]);
  });
});
