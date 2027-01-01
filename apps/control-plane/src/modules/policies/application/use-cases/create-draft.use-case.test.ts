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
import { PolicyStatuses, type PolicyStatus } from "../../domain/enums/policy-status.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import type { ICreateDraftInput } from "../ports/use-cases/create-draft.use-case.port.ts";
import { RuleActions } from "../../domain/enums/rule-action.enum.ts";
import { CreateDraftUseCase } from "./create-draft.use-case.ts";

const T0 = new Date("2026-12-31T10:00:00Z");
const IP = "198.51.100.9";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

const RULE_TEXT = 'args.customer == "acme-private"';
const AGENT_TEXT = "Ask the finance lead.";

function setup() {
  const store = new InMemoryPoliciesStore();
  const transaction = new InMemoryPoliciesTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const createDraft = new CreateDraftUseCase({ transaction, ids, clock });

  function input(overrides: Partial<ICreateDraftInput> = {}): ICreateDraftInput {
    return { workspaceId: WORKSPACE_ID, userId: USER_ID, ip: IP, ...overrides };
  }

  function seed(
    versionNo: number,
    status: PolicyStatus,
    ruleKey = `rule-${String(versionNo)}`,
    workspaceId = WORKSPACE_ID,
  ) {
    return store.seedVersion({
      workspaceId,
      versionNo,
      status,
      createdBy: USER_ID,
      at: T0,
      rules: [aRuleInput({ ruleKey, expression: RULE_TEXT, agentMessage: AGENT_TEXT })],
    });
  }

  return { store, transaction, ids, createDraft, input, seed };
}

describe("CreateDraft: refusals keep nothing", () => {
  it.each([0, -1, 1.5, Number.NaN, 2_147_483_648])(
    "answers versionNotFound for fromVersionNo %s before any transaction",
    async (fromVersionNo) => {
      const { createDraft, input, transaction, store } = setup();

      const error = await rejectionOf(createDraft.execute(input({ fromVersionNo })));

      expect(error.code).toBe(ErrorCodes.NOT_FOUND);
      expect(error.message).toBe(PoliciesErrors.versionNotFound().message);
      expect(transaction.workspacesSeen).toEqual([]);
      expect(store.calls).toEqual([]);
    },
  );

  it("refuses a second draft with VF_DRAFT_EXISTS", async () => {
    const { createDraft, input, store } = setup();
    await createDraft.execute(input());

    const error = await rejectionOf(createDraft.execute(input()));

    expect(error.code).toBe(ErrorCodes.DRAFT_EXISTS);
    expect(store.versions.size).toBe(1);
    expect(store.configChanges).toHaveLength(1);
  });

  it.each([
    ["an unknown number", 9],
    ["the number the new draft itself gets", 3],
    ["a discarded version", 2],
  ])("answers versionNotFound for %s and keeps no draft", async (_label, fromVersionNo) => {
    const { createDraft, input, store, seed } = setup();
    seed(1, PolicyStatuses.PUBLISHED);
    seed(2, PolicyStatuses.DISCARDED);

    const error = await rejectionOf(createDraft.execute(input({ fromVersionNo })));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(PoliciesErrors.versionNotFound().message);
    expect(store.versions.size).toBe(2);
    expect(store.draftOf(WORKSPACE_ID)).toBeUndefined();
    expect(store.configChanges).toEqual([]);
  });

  it("answers versionNotFound for another workspace's published version", async () => {
    const { createDraft, input, store, seed } = setup();
    seed(4, PolicyStatuses.PUBLISHED, "theirs", OTHER_WORKSPACE_ID);

    const error = await rejectionOf(createDraft.execute(input({ fromVersionNo: 4 })));

    expect(error.message).toBe(PoliciesErrors.versionNotFound().message);
    expect(store.versionsOf(WORKSPACE_ID)).toEqual([]);
  });

  it("keeps no draft and no rules when recording the event fails", async () => {
    const { createDraft, input, store, seed, transaction } = setup();
    seed(1, PolicyStatuses.PUBLISHED);
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    await expect(createDraft.execute(input())).rejects.toThrow("outbox down");

    expect(store.versions.size).toBe(1);
    expect(store.rules.size).toBe(1);
  });
});

describe("CreateDraft: success", () => {
  it("creates an empty draft v1 when nothing was ever published", async () => {
    const { createDraft, input, store, ids, transaction } = setup();

    const result = await createDraft.execute(input());

    expect(result).toStrictEqual({
      id: ids.issued[0],
      versionNo: 1,
      status: PolicyStatuses.DRAFT,
      version: 1,
      basedOnVersionNo: null,
      changeNote: null,
      validatedAt: null,
      publishedAt: null,
      publishedBy: null,
      createdAt: T0,
      updatedAt: T0,
      rules: [],
    });
    expect(store.draftOf(WORKSPACE_ID)?.createdBy?.value).toBe(USER_ID.value);
    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
  });

  it("inserts the draft before it reads the active version", async () => {
    const { createDraft, input, store, seed } = setup();
    seed(1, PolicyStatuses.PUBLISHED);

    await createDraft.execute(input());

    expect(store.calls[0]).toBe("versions.insertDraft");
    expect(store.calls.indexOf("activePolicies.findActiveVersionId")).toBeGreaterThan(0);
  });

  it("inserts the draft before it looks up a given version", async () => {
    const { createDraft, input, store, seed } = setup();
    seed(1, PolicyStatuses.PUBLISHED);

    await createDraft.execute(input({ fromVersionNo: 1 }));

    expect(store.calls[0]).toBe("versions.insertDraft");
    expect(store.calls.indexOf("versions.findByNumber")).toBeGreaterThan(0);
  });

  it("copies the active version's rules under new ids by default", async () => {
    const { createDraft, input, store, seed } = setup();
    seed(1, PolicyStatuses.SUPERSEDED);
    const active = seed(2, PolicyStatuses.PUBLISHED);
    const [source] = store.rulesOf(active.id.value);

    const result = await createDraft.execute(input());

    expect(result.versionNo).toBe(3);
    expect(result.basedOnVersionNo).toBe(2);
    expect(result.version).toBe(2);
    expect(result.validatedAt).toBeNull();
    expect(result.rules).toStrictEqual([
      {
        ruleKey: "rule-2",
        name: "Block DROP",
        description: null,
        priority: 100,
        expression: RULE_TEXT,
        action: RuleActions.BLOCK,
        approvalRoute: null,
        agentMessage: AGENT_TEXT,
        templateId: null,
        isEnabled: true,
      },
    ]);
    const [copy] = store.rulesOf(result.id);
    expect(copy?.id).not.toBe(source?.id);
    expect(store.rulesOf(active.id.value)).toHaveLength(1);
    expect(store.draftOf(WORKSPACE_ID)?.basedOn?.id.equals(active.id)).toBe(true);
  });

  it("copies a superseded version when its number is given", async () => {
    const { createDraft, input, seed } = setup();
    seed(1, PolicyStatuses.SUPERSEDED);
    seed(2, PolicyStatuses.PUBLISHED);

    const result = await createDraft.execute(input({ fromVersionNo: 1 }));

    expect(result.basedOnVersionNo).toBe(1);
    expect(result.rules.map((rule) => rule.ruleKey)).toEqual(["rule-1"]);
  });

  it("ignores another workspace's draft, numbers and active version", async () => {
    const { createDraft, input, seed } = setup();
    seed(4, PolicyStatuses.PUBLISHED, "theirs", OTHER_WORKSPACE_ID);
    seed(5, PolicyStatuses.DRAFT, "theirs-too", OTHER_WORKSPACE_ID);

    const result = await createDraft.execute(input());

    expect(result.versionNo).toBe(1);
    expect(result.basedOnVersionNo).toBeNull();
    expect(result.rules).toEqual([]);
  });

  it("records policy.draft_created with the number and no rule text", async () => {
    const { createDraft, input, store, seed } = setup();
    seed(1, PolicyStatuses.PUBLISHED);

    const result = await createDraft.execute(input());

    expect(store.configChanges).toStrictEqual([
      {
        workspaceId: WORKSPACE_ID,
        eventType: ConfigChangeEventTypes.DRAFT_CREATED,
        entityType: ConfigChangeEntityTypes.POLICY,
        entityId: result.id,
        entityNameAtEvent: "v2",
        actorUserId: USER_ID,
        actorIp: IP,
        changedFields: [],
        summary: "Policy draft created.",
        occurredAt: T0,
        configVersion: 0n,
        policyVersionNo: 2,
      },
    ]);
    expect(jsonText(store.configChanges)).not.toContain("acme-private");
    expect(jsonText(store.configChanges)).not.toContain(AGENT_TEXT);
  });
});
