import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { aRuleInput } from "../../../../../test/builders/policy-draft.builder.ts";
import { InMemoryPoliciesStore } from "../../../../../test/fakes/policies/repositories/in-memory-policies-store.ts";
import { InMemoryPoliciesTransaction } from "../../../../../test/fakes/policies/services/in-memory-policies-transaction.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { rejectionOf } from "../../../../../test/unit/domain-failure.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { PolicyStatuses } from "../../domain/enums/policy-status.enum.ts";
import { RuleActions } from "../../domain/enums/rule-action.enum.ts";
import { TemplateCategories } from "../../domain/enums/template-category.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { RuleTemplateId } from "../../domain/value-objects/rule-template-id.value-object.ts";
import type {
  IPolicyRuleInput,
  IUpdateDraftInput,
} from "../ports/use-cases/update-draft.use-case.port.ts";
import { UpdateDraftUseCase } from "./update-draft.use-case.ts";

const T0 = new Date("2026-12-31T10:00:00Z");
const T1 = new Date("2026-12-31T11:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const TEMPLATE_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f20";
const UNKNOWN_TEMPLATE_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f21";

const STORED = aRuleInput({ ruleKey: "stored", isEnabled: false });

function setup() {
  const store = new InMemoryPoliciesStore();
  const transaction = new InMemoryPoliciesTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const updateDraft = new UpdateDraftUseCase({ transaction, ids, clock });
  const draft = store.seedVersion({
    workspaceId: WORKSPACE_ID,
    versionNo: 1,
    status: PolicyStatuses.DRAFT,
    createdBy: USER_ID,
    at: T0,
    rules: [STORED],
  });

  function input(
    rules: readonly IPolicyRuleInput[],
    overrides: Partial<IUpdateDraftInput> = {},
  ): IUpdateDraftInput {
    return { workspaceId: WORKSPACE_ID, userId: USER_ID, version: 1, rules, ...overrides };
  }

  function storedKeys(): string[] {
    return store.rulesOf(draft.id.value).map((rule) => rule.key.value);
  }

  function assertUntouched(): void {
    expect(storedKeys()).toEqual(["stored"]);
    expect(store.draftOf(WORKSPACE_ID)?.version).toBe(1);
  }

  return { store, transaction, clock, updateDraft, draft, input, storedKeys, assertUntouched };
}

function numbered(count: number): IPolicyRuleInput[] {
  return Array.from({ length: count }, (_unused, index) =>
    aRuleInput({ ruleKey: `rule-${String(index)}` }),
  );
}

describe("UpdateDraft: rules are checked before any transaction", () => {
  it.each<[string, IPolicyRuleInput[], string, string]>([
    ["501 rules", numbered(501), "rules", ErrorRules.LENGTH],
    [
      "a repeated key",
      [aRuleInput({ ruleKey: "aa" }), aRuleInput({ ruleKey: "aa" })],
      "rules.1.ruleKey",
      ErrorRules.UNIQUE,
    ],
    [
      "an expression over 4,096 bytes",
      [aRuleInput({ expression: "a".repeat(4097) })],
      "rules.0.expression",
      ErrorRules.LENGTH,
    ],
    [
      "control characters",
      [aRuleInput({ ruleKey: "aa" }), aRuleInput({ expression: "a\u0000" })],
      "rules.1.expression",
      ErrorRules.NO_CONTROL_CHARACTERS,
    ],
  ])(
    "refuses 501 rules, a repeated key, an expression over 4,096 bytes and control characters: %s",
    async (_label, rules, field, broken) => {
      const { updateDraft, input, transaction, assertUntouched } = setup();

      const error = await rejectionOf(updateDraft.execute(input(rules)));

      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toEqual([{ field, rule: broken }]);
      expect(transaction.workspacesSeen).toEqual([]);
      assertUntouched();
    },
  );

  it("refuses a route on a rule that needs no approval, and require_approval without a route", async () => {
    const { updateDraft, input, transaction, assertUntouched } = setup();

    const unwanted = await rejectionOf(
      updateDraft.execute(input([aRuleInput({ approvalRoute: "db-owners" })])),
    );
    const missing = await rejectionOf(
      updateDraft.execute(input([aRuleInput({ action: RuleActions.REQUIRE_APPROVAL })])),
    );

    expect(unwanted.details).toEqual([
      { field: "rules.0.approvalRoute", rule: ErrorRules.NOT_ALLOWED },
    ]);
    expect(missing.details).toEqual([
      { field: "rules.0.approvalRoute", rule: ErrorRules.REQUIRED },
    ]);
    expect(transaction.workspacesSeen).toEqual([]);
    assertUntouched();
  });
});

describe("UpdateDraft: refusals change nothing", () => {
  it("answers draftNotFound when the workspace has no draft", async () => {
    const { updateDraft, input, store } = setup();
    store.versions.clear();

    const error = await rejectionOf(updateDraft.execute(input([aRuleInput()])));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
  });

  it("never touches another workspace's draft", async () => {
    const { updateDraft, input, assertUntouched } = setup();

    const error = await rejectionOf(
      updateDraft.execute(input([aRuleInput()], { workspaceId: OTHER_WORKSPACE_ID })),
    );

    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
    assertUntouched();
  });

  it("refuses an update with an old version", async () => {
    const { updateDraft, input, storedKeys } = setup();
    await updateDraft.execute(input([aRuleInput({ ruleKey: "first" })]));

    const error = await rejectionOf(
      updateDraft.execute(input([aRuleInput({ ruleKey: "second" })])),
    );

    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    expect(storedKeys()).toEqual(["first"]);
  });

  it("refuses an old version even when the rules equal the stored ones", async () => {
    const { updateDraft, input, assertUntouched } = setup();

    const error = await rejectionOf(updateDraft.execute(input([STORED], { version: 2 })));

    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    assertUntouched();
  });

  it("two updates at once: one wins", async () => {
    const { updateDraft, input, store, draft, storedKeys } = setup();

    const results = await Promise.allSettled([
      updateDraft.execute(input([aRuleInput({ ruleKey: "first" })])),
      updateDraft.execute(input([aRuleInput({ ruleKey: "second" })])),
    ]);

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    expect(results[1]).toMatchObject({ reason: { code: ErrorCodes.VERSION_CONFLICT } });
    expect(storedKeys()).toEqual(["first"]);
    expect(store.versions.get(draft.id.value)?.version).toBe(2);
    expect(store.calls).toContain("versions.findDraftForUpdate");
  });

  it("names the first rule that uses an unknown template", async () => {
    const { updateDraft, input, assertUntouched } = setup();

    const error = await rejectionOf(
      updateDraft.execute(
        input([
          aRuleInput({ ruleKey: "aa" }),
          aRuleInput({ ruleKey: "bb", templateId: UNKNOWN_TEMPLATE_ID }),
          aRuleInput({ ruleKey: "cc", templateId: UNKNOWN_TEMPLATE_ID }),
        ]),
      ),
    );

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field: "rules.1.templateId", rule: ErrorRules.NOT_ALLOWED }]);
    assertUntouched();
  });

  it("keeps the old rules, version and validation when saving the rules fails", async () => {
    const { updateDraft, input, store, transaction, assertUntouched } = setup();
    store.markValidated(WORKSPACE_ID, T0);
    transaction.repositories.rules.failWith(new Error("database down"));

    await expect(updateDraft.execute(input([aRuleInput()]))).rejects.toThrow("database down");

    assertUntouched();
    expect(store.draftOf(WORKSPACE_ID)?.validatedAt).toEqual(T0);
  });
});

describe("UpdateDraft: saving", () => {
  it("switching a rule on drops the validation", async () => {
    const { updateDraft, input, store } = setup();
    store.markValidated(WORKSPACE_ID, T0);

    const result = await updateDraft.execute(input([{ ...STORED, isEnabled: true }]));

    expect(result.validatedAt).toBeNull();
    expect(result.version).toBe(2);
    expect(result.rules[0]?.isEnabled).toBe(true);
    expect(store.draftOf(WORKSPACE_ID)?.validatedAt).toBeNull();
  });

  it("clears the validation before it replaces the rules, and records no event", async () => {
    const { updateDraft, input, store, clock } = setup();
    store.markValidated(WORKSPACE_ID, T0);
    clock.advanceSeconds(3600);

    const result = await updateDraft.execute(input([aRuleInput({ ruleKey: "new" })]));

    expect(store.calls.indexOf("versions.updateDraft")).toBeGreaterThanOrEqual(0);
    expect(store.calls.indexOf("versions.updateDraft")).toBeLessThan(
      store.calls.indexOf("rules.replaceAll"),
    );
    expect(result.updatedAt).toEqual(T1);
    expect(store.configChanges).toEqual([]);
  });

  it("replaces every rule and returns them by priority, then key", async () => {
    const { updateDraft, input, storedKeys, transaction } = setup();

    const result = await updateDraft.execute(
      input([
        aRuleInput({ ruleKey: "bb", priority: 5 }),
        aRuleInput({ ruleKey: "cc", priority: 1 }),
        aRuleInput({ ruleKey: "aa", priority: 5 }),
      ]),
    );

    expect(result.rules.map((rule) => rule.ruleKey)).toEqual(["cc", "aa", "bb"]);
    expect(storedKeys().sort()).toEqual(["aa", "bb", "cc"]);
    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
  });

  it("accepts an empty list of rules", async () => {
    const { updateDraft, input, storedKeys } = setup();

    const result = await updateDraft.execute(input([]));

    expect(result.rules).toEqual([]);
    expect(storedKeys()).toEqual([]);
  });

  it("accepts a template that exists but is no longer active", async () => {
    const { updateDraft, input, store } = setup();
    store.templates.push({
      id: RuleTemplateId.create(TEMPLATE_ID),
      key: "block-tool",
      templateVersion: 1,
      category: TemplateCategories.GENERAL,
      name: "Block a tool",
      description: "Blocks one tool.",
      expressionTemplate: "tool.name == {{tool}}",
      parameters: [],
      defaultAction: RuleActions.BLOCK,
      isActive: false,
    });

    const result = await updateDraft.execute(input([aRuleInput({ templateId: TEMPLATE_ID })]));

    expect(result.rules[0]?.templateId).toBe(TEMPLATE_ID);
  });

  it("writes nothing and keeps the validation when the content is the same", async () => {
    const { updateDraft, input, store, clock } = setup();
    store.markValidated(WORKSPACE_ID, T0);
    clock.advanceSeconds(3600);

    const result = await updateDraft.execute(input([STORED]));

    expect(result.version).toBe(1);
    expect(result.validatedAt).toEqual(T0);
    expect(result.updatedAt).toEqual(T0);
    expect(result.rules.map((rule) => rule.ruleKey)).toEqual(["stored"]);
    expect(store.calls).not.toContain("versions.updateDraft");
    expect(store.calls).not.toContain("rules.replaceAll");
    expect(store.configChanges).toEqual([]);
  });
});
