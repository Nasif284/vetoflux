import { ErrorCodes, ErrorRules, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { aRuleInput } from "../../../../../test/builders/policy-draft.builder.ts";
import { InMemoryPoliciesStore } from "../../../../../test/fakes/policies/repositories/in-memory-policies-store.ts";
import { FakeValidationRateLimiter } from "../../../../../test/fakes/policies/services/fake-validation-rate-limiter.ts";
import { FakeValidationSlots } from "../../../../../test/fakes/policies/services/fake-validation-slots.ts";
import { InMemoryPoliciesTransaction } from "../../../../../test/fakes/policies/services/in-memory-policies-transaction.ts";
import { RecordingValidationReporter } from "../../../../../test/fakes/policies/services/recording-validation-reporter.ts";
import { ScriptedPolicyValidator } from "../../../../../test/fakes/policies/services/scripted-policy-validator.ts";
import {
  BUNDLE_BYTES,
  BUNDLE_HASH,
  bundleContentFor,
  refusalOf,
  validAnswerFor,
} from "../../../../../test/fakes/policies/services/valid-policy-answer.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { rejectionOf } from "../../../../../test/unit/domain-failure.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { PolicyAnswerProblems } from "../../domain/enums/policy-answer-problem.enum.ts";
import { PolicyStatuses } from "../../domain/enums/policy-status.enum.ts";
import { PolicyWarnings } from "../../domain/enums/policy-warning.enum.ts";
import { RuleActions } from "../../domain/enums/rule-action.enum.ts";
import { RuleProblems } from "../../domain/enums/rule-problem.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { PolicyVersionId } from "../../domain/value-objects/policy-version-id.value-object.ts";
import type {
  ICompiledRule,
  IPolicyToValidate,
  IPolicyValidatorAnswer,
  IReportedProblem,
} from "../ports/services/policy-validator.port.ts";
import type { IPolicyRuleInput } from "../ports/use-cases/update-draft.use-case.port.ts";
import type { IValidateDraftInput } from "../ports/use-cases/validate-draft.use-case.port.ts";
import type { IValidationReport } from "../ports/services/validation-reporter.port.ts";
import { ValidateDraftUseCase } from "./validate-draft.use-case.ts";

const T0 = new Date("2026-12-31T10:00:00Z");
const T1 = new Date("2026-12-31T11:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const REQUEST_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99";
const NEW_DRAFT_ID = PolicyVersionId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f50");
const OTHER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f51";
// Markers that no error may carry.
const PRIVATE_EXPRESSION = 'args.customer == "private-customer"';
const PRIVATE_MESSAGE = "private-agent-message";
const LEAKED = /private|nobody/;
const MAX_BYTES = 262_144;

// In RuleSet order: off-first (disabled), beta, alpha, gamma.
const RULES: IPolicyRuleInput[] = [
  aRuleInput({ ruleKey: "gamma", priority: 30 }),
  aRuleInput({ ruleKey: "alpha", priority: 20 }),
  aRuleInput({
    ruleKey: "beta",
    priority: 10,
    expression: PRIVATE_EXPRESSION,
    agentMessage: PRIVATE_MESSAGE,
  }),
  aRuleInput({ ruleKey: "off-first", priority: 1, isEnabled: false }),
];

const INPUT: IValidateDraftInput = {
  workspaceId: WORKSPACE_ID,
  userId: USER_ID,
  requestId: REQUEST_ID,
};

function setup(rules: readonly IPolicyRuleInput[] = RULES) {
  const store = new InMemoryPoliciesStore();
  const transaction = new InMemoryPoliciesTransaction(store);
  const validator = new ScriptedPolicyValidator();
  validator.watchTransaction(() => transaction.isOpen);
  const slots = new FakeValidationSlots();
  const rateLimiter = new FakeValidationRateLimiter();
  const reporter = new RecordingValidationReporter();
  const clock = new FixedClock(T1);
  const validateDraft = new ValidateDraftUseCase({
    transaction,
    validator,
    slots,
    rateLimiter,
    reporter,
    clock,
  });
  const draft = store.seedVersion({
    workspaceId: WORKSPACE_ID,
    versionNo: 3,
    status: PolicyStatuses.DRAFT,
    createdBy: USER_ID,
    at: T0,
    rules,
  });

  function answer(script: (policy: IPolicyToValidate) => IPolicyValidatorAnswer): void {
    validator.willAnswer(script);
  }

  function assertNothingSaved(id = draft.id.value): void {
    expect(store.versions.get(id)?.validatedAt ?? null).toBeNull();
    expect(store.bundles.size).toBe(0);
    expect(store.configChanges).toEqual([]);
    expect(store.calls).not.toContain("rules.replaceAll");
    expect(slots.held).toEqual([]);
  }

  async function editDraft(): Promise<void> {
    await transaction.asWorkspace(INPUT, async ({ versions }) => {
      const current = await versions.findDraftForUpdate(WORKSPACE_ID);
      if (current !== null) {
        current.recordEdit(T1);
        await versions.updateDraft(current);
      }
    });
  }

  async function discardDraft(): Promise<void> {
    await transaction.asWorkspace(INPUT, async ({ versions }) => {
      const current = await versions.findDraftForUpdate(WORKSPACE_ID);
      if (current !== null) {
        current.discard(T1);
        await versions.updateDraft(current);
      }
    });
  }

  return {
    store,
    transaction,
    validator,
    slots,
    rateLimiter,
    reporter,
    clock,
    validateDraft,
    draft,
    answer,
    assertNothingSaved,
    editDraft,
    discardDraft,
  };
}

function problem<Code>(ruleKey: string, code: Code, line = 0, column = 0): IReportedProblem<Code> {
  return { ruleKey, code, line, column };
}

function unknownCode(ruleKey: string): IReportedProblem<never> {
  return { ruleKey, code: null, line: 0, column: 0 };
}

function everythingIn(error: DomainError): string {
  const cause = error.cause instanceof Error ? error.cause : null;
  return JSON.stringify([
    error.message,
    error.details,
    cause?.message,
    cause === null ? error.cause : Object.entries(cause),
  ]);
}

describe("ValidateDraft: limits come first", () => {
  it("answers rate limited without a free slot, and counts and checks nothing", async () => {
    const { validateDraft, slots, rateLimiter, validator, store } = setup();
    slots.isFull = true;

    const error = await rejectionOf(validateDraft.execute(INPUT));

    expect(error.code).toBe(ErrorCodes.RATE_LIMITED);
    expect(error.retryAfterSeconds).toBe(5);
    expect(rateLimiter.callers).toEqual([]);
    expect(validator.calls).toEqual([]);
    expect(store.calls).toEqual([]);
  });

  it("refuses the eleventh validation in a minute, and a second one at the same time", async () => {
    const { validateDraft, validator, rateLimiter, slots, answer } = setup();
    let second: DomainError | undefined;
    validator.duringNextCall(async () => {
      second = await rejectionOf(validateDraft.execute(INPUT));
    });
    for (let i = 0; i < 10; i += 1) {
      answer((policy) => validAnswerFor(policy));
      await validateDraft.execute(INPUT);
    }

    const eleventh = await rejectionOf(validateDraft.execute(INPUT));

    expect(second?.code).toBe(ErrorCodes.RATE_LIMITED);
    expect(second?.retryAfterSeconds).toBe(5);
    expect(eleventh.code).toBe(ErrorCodes.RATE_LIMITED);
    expect(eleventh.retryAfterSeconds).toBe(rateLimiter.retryAfterSeconds);
    expect(validator.calls).toHaveLength(10);
    expect(slots.held).toEqual([]);
  });

  it("passes on a failure of the rate limiter and frees the slot", async () => {
    const { validateDraft, rateLimiter, validator, assertNothingSaved } = setup();
    const failure = new Error("the limiter cannot count");
    rateLimiter.failWith(failure);

    await expect(validateDraft.execute(INPUT)).rejects.toBe(failure);

    expect(validator.calls).toEqual([]);
    assertNothingSaved();
  });
});

describe("ValidateDraft: drafts that are not sent to S2", () => {
  it("answers draftNotFound when the workspace has no draft", async () => {
    const { validateDraft, store, validator, slots } = setup();
    store.versions.clear();

    const error = await rejectionOf(validateDraft.execute(INPUT));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
    expect(validator.calls).toEqual([]);
    expect(slots.held).toEqual([]);
  });

  it("never reaches another workspace's draft", async () => {
    const { validateDraft, validator, transaction, assertNothingSaved } = setup();

    const error = await rejectionOf(
      validateDraft.execute({ ...INPUT, workspaceId: OTHER_WORKSPACE_ID }),
    );

    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
    expect(validator.calls).toEqual([]);
    expect(transaction.workspacesSeen).toEqual([
      { workspaceId: OTHER_WORKSPACE_ID, userId: USER_ID },
    ]);
    assertNothingSaved();
  });

  it.each<[string, IPolicyRuleInput[]]>([
    ["no rules", []],
    ["only disabled rules", [aRuleInput({ isEnabled: false })]],
  ])("refuses a draft without an enabled rule: %s", async (_label, rules) => {
    const { validateDraft, validator, assertNothingSaved } = setup(rules);

    const error = await rejectionOf(validateDraft.execute(INPUT));

    expect(error.code).toBe(ErrorCodes.RULE_INVALID);
    expect(error.details).toStrictEqual([{ field: "rules", rule: ErrorRules.REQUIRED }]);
    expect(validator.calls).toEqual([]);
    assertNothingSaved();
  });
});

describe("ValidateDraft: the call to S2", () => {
  it("sends only the enabled rules, by priority then key, outside any transaction", async () => {
    const { validateDraft, validator, draft, answer } = setup();
    answer((policy) => validAnswerFor(policy));

    await validateDraft.execute(INPUT);

    expect(validator.calls).toHaveLength(1);
    const [sent] = validator.calls;
    expect(sent?.requestId).toBe(REQUEST_ID);
    expect(sent?.workspaceId.value).toBe(WORKSPACE_ID.value);
    expect(sent?.versionId.value).toBe(draft.id.value);
    expect(sent?.versionNo.value).toBe(3);
    expect(sent?.rules.map((rule) => rule.key.value)).toEqual(["beta", "alpha", "gamma"]);
    expect(validator.calledWhileTransactionOpen).toEqual([false]);
  });

  it.each([
    ["stays unvalidated when S2 times out", PoliciesErrors.validationTooSlow()],
    ["stays unvalidated when S2 is unreachable", PoliciesErrors.policyEngineUnavailable()],
  ])("%s", async (_name, failure) => {
    const { validateDraft, validator, assertNothingSaved } = setup();
    validator.willFail(failure);

    await expect(validateDraft.execute(INPUT)).rejects.toBe(failure);

    expect(validator.calls).toHaveLength(1);
    assertNothingSaved();
  });
});

type Answer = (policy: IPolicyToValidate) => IPolicyValidatorAnswer;

function withContent(
  change: Partial<NonNullable<IPolicyValidatorAnswer["bundle"]["content"]>>,
): Answer {
  return (policy) =>
    validAnswerFor(policy, { content: { ...bundleContentFor(policy), ...change } });
}

function withKeys(...keys: string[]): Answer {
  return (policy) => {
    const { rules } = bundleContentFor(policy);
    const [first] = rules;
    if (first === undefined) {
      throw new Error("test setup: the policy has no rule");
    }
    const changed = keys.map((key) => rules.find((rule) => rule.key === key) ?? { ...first, key });
    return withContent({ rules: changed })(policy);
  };
}

function withFirstRule(change: Partial<ICompiledRule>): Answer {
  return (policy) => {
    const rules = bundleContentFor(policy).rules.map((rule, index) =>
      index === 0 ? { ...rule, ...change } : rule,
    );
    return withContent({ rules })(policy);
  };
}

const A_SYNTAX_ERROR = problem("beta", RuleProblems.SYNTAX, 1, 1);
const HASH_OF_31 = new Uint8Array(31).fill(7);
const OTHER_HASH = Uint8Array.from([...BUNDLE_HASH.slice(0, 31), 8]);

describe("ValidateDraft: answers of S2 that are not trusted", () => {
  const p = PolicyAnswerProblems;

  it.each<[string, string, Answer]>([
    [
      "valid with errors",
      p.VALID_WITH_ERRORS,
      (policy) => ({ ...validAnswerFor(policy), errors: [A_SYNTAX_ERROR] }),
    ],
    ["not valid without errors", p.INVALID_WITHOUT_ERRORS, () => refusalOf([])],
    ["an unknown error code", p.UNKNOWN_CODE, () => refusalOf([unknownCode("beta")])],
    [
      "an unknown warning code",
      p.UNKNOWN_CODE,
      (policy) => ({ ...validAnswerFor(policy), warnings: [unknownCode("beta")] }),
    ],
    [
      "an unknown warning code beside a proper error",
      p.UNKNOWN_CODE,
      () => refusalOf([A_SYNTAX_ERROR], [unknownCode("beta")]),
    ],
    [
      "an error for an unknown rule",
      p.UNKNOWN_RULE,
      () => refusalOf([problem("nobody", RuleProblems.SYNTAX)]),
    ],
    [
      "an error for a disabled rule",
      p.UNKNOWN_RULE,
      () => refusalOf([problem("off-first", RuleProblems.SYNTAX)]),
    ],
    [
      "an error without a rule that is not about the size",
      p.UNKNOWN_RULE,
      () => refusalOf([problem("", RuleProblems.SYNTAX)]),
    ],
    [
      "a warning for an unknown rule",
      p.UNKNOWN_RULE,
      (policy) => ({
        ...validAnswerFor(policy),
        warnings: [problem("nobody", PolicyWarnings.UNGUARDED_ARGUMENT)],
      }),
    ],
    [
      "a bundle over 262144 bytes",
      p.BUNDLE_SIZE,
      (policy) => validAnswerFor(policy, { bytes: new Uint8Array(MAX_BYTES + 1) }),
    ],
    [
      "a stated hash of 31 bytes",
      p.BUNDLE_HASH,
      (policy) => validAnswerFor(policy, { statedHash: HASH_OF_31 }),
    ],
    ["a wrong hash", p.BUNDLE_HASH, (policy) => validAnswerFor(policy, { statedHash: OTHER_HASH })],
    [
      "unreadable bytes",
      p.BUNDLE_UNREADABLE,
      (policy) => validAnswerFor(policy, { content: null }),
    ],
    ["another workspace", p.BUNDLE_FOREIGN, withContent({ workspaceId: OTHER_WORKSPACE_ID.value })],
    ["another version id", p.BUNDLE_FOREIGN, withContent({ policyVersionId: OTHER_ID })],
    ["another version number", p.BUNDLE_FOREIGN, withContent({ policyVersionNo: 4 })],
    ["a missing rule", p.BUNDLE_FOREIGN, withKeys("beta", "alpha")],
    ["an extra rule", p.BUNDLE_FOREIGN, withKeys("beta", "alpha", "gamma", "off-first")],
    ["a repeated rule", p.BUNDLE_FOREIGN, withKeys("beta", "alpha", "gamma", "gamma")],
    ["a repeated rule for a missing one", p.BUNDLE_FOREIGN, withKeys("beta", "beta", "gamma")],
    ["another format version", p.BUNDLE_FOREIGN, withContent({ formatVersion: 2 })],
    ["a weaker action", p.BUNDLE_FOREIGN, withFirstRule({ action: RuleActions.LOG_ONLY })],
    ["an unknown action", p.BUNDLE_FOREIGN, withFirstRule({ action: null })],
    ["another expression", p.BUNDLE_FOREIGN, withFirstRule({ expression: "false" })],
    ["a rule switched off", p.BUNDLE_FOREIGN, withFirstRule({ isEnabled: false })],
    ["another priority", p.BUNDLE_FOREIGN, withFirstRule({ priority: 9_999 })],
    ["another approval route", p.BUNDLE_FOREIGN, withFirstRule({ approvalRoute: "nobody" })],
    ["another agent message", p.BUNDLE_FOREIGN, withFirstRule({ agentMessage: "Go on." })],
  ])("saves nothing for %s", async (_label, expected, script) => {
    const { validateDraft, answer, assertNothingSaved } = setup();
    answer(script);

    const error = await rejectionOf(validateDraft.execute(INPUT));

    expect(error.code).toBe(ErrorCodes.DEPENDENCY_UNAVAILABLE);
    expect(error.cause).toMatchObject({ code: expected });
    expect(everythingIn(error)).not.toMatch(LEAKED);
    assertNothingSaved();
  });

  it("stays unvalidated when S2 answers valid without a bundle", async () => {
    const { validateDraft, answer, assertNothingSaved } = setup();
    answer((policy) => validAnswerFor(policy, { bytes: new Uint8Array() }));

    const error = await rejectionOf(validateDraft.execute(INPUT));

    expect(error.cause).toMatchObject({ code: PolicyAnswerProblems.BUNDLE_SIZE });
    assertNothingSaved();
  });
});

describe("ValidateDraft: rules S2 refuses", () => {
  it("reports each problem with its rule, line and column", async () => {
    const { validateDraft, answer, assertNothingSaved } = setup();
    answer(() =>
      refusalOf([
        problem("gamma", RuleProblems.UNKNOWN_FIELD, 2, 9),
        problem("beta", RuleProblems.SYNTAX),
        problem("alpha", RuleProblems.TOO_COMPLEX, 4, 0),
        problem("", RuleProblems.BUNDLE_TOO_LARGE),
      ]),
    );

    const error = await rejectionOf(validateDraft.execute(INPUT));

    expect(error.code).toBe(ErrorCodes.RULE_INVALID);
    expect(error.message).toBe(PoliciesErrors.rulesRefused([]).message);
    // Places count the disabled rule too, as GET draft lists it.
    expect(error.details).toStrictEqual([
      { field: "rules.3.expression", rule: RuleProblems.UNKNOWN_FIELD, line: 2, column: 9 },
      { field: "rules.1.expression", rule: RuleProblems.SYNTAX },
      { field: "rules.2.expression", rule: RuleProblems.TOO_COMPLEX, line: 4 },
      { field: "rules", rule: RuleProblems.BUNDLE_TOO_LARGE },
    ]);
    expect(everythingIn(error)).not.toMatch(LEAKED);
    assertNothingSaved();
  });
});

describe("ValidateDraft: the draft changes during the check", () => {
  async function assertStale(run: Promise<unknown>): Promise<void> {
    const error = await rejectionOf(run);

    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    expect(error.message).toBe(PoliciesErrors.draftChangedDuringValidation().message);
    expect(everythingIn(error)).not.toMatch(LEAKED);
  }

  it("saves nothing when the draft was edited during the check", async () => {
    const { validateDraft, validator, answer, editDraft, assertNothingSaved, store } = setup();
    validator.duringNextCall(editDraft);
    answer((policy) => validAnswerFor(policy));

    await assertStale(validateDraft.execute(INPUT));

    expect(store.calls).not.toContain("versions.saveValidation");
    assertNothingSaved();
  });

  it("saves nothing when the draft was discarded during the check", async () => {
    const { validateDraft, validator, answer, discardDraft, assertNothingSaved } = setup();
    validator.duringNextCall(discardDraft);
    answer((policy) => validAnswerFor(policy));

    await assertStale(validateDraft.execute(INPUT));

    assertNothingSaved();
  });

  it("saves nothing when the draft was discarded and a new one created during the check", async () => {
    const context = setup();
    const { validateDraft, validator, transaction, answer, assertNothingSaved } = context;
    validator.duringNextCall(async () => {
      await context.discardDraft();
      await transaction.asWorkspace(INPUT, ({ versions }) =>
        versions.insertDraft({
          id: NEW_DRAFT_ID,
          workspaceId: WORKSPACE_ID,
          createdBy: USER_ID,
          now: T1,
        }),
      );
    });
    answer((policy) => validAnswerFor(policy));

    await assertStale(validateDraft.execute(INPUT));

    assertNothingSaved(NEW_DRAFT_ID.value);
  });
});

describe("ValidateDraft: a valid draft", () => {
  it("stores the bundle and the time, keeps the version and writes nothing else", async () => {
    const { validateDraft, answer, store, draft, slots, transaction } = setup();
    answer(withKeys("gamma", "alpha", "beta"));

    const result = await validateDraft.execute(INPUT);

    expect(result).toEqual({ versionNo: 3, version: 1, validatedAt: T1, warnings: [] });
    const stored = store.versions.get(draft.id.value);
    expect(stored?.validatedAt).toEqual(T1);
    expect(stored?.updatedAt).toEqual(T1);
    expect(stored?.version).toBe(1);
    const bundle = store.bundles.get(draft.id.value);
    expect(bundle?.bytes).toEqual(Uint8Array.from(BUNDLE_BYTES));
    expect(bundle?.hash).toEqual(Uint8Array.from(BUNDLE_HASH));
    expect(store.calls).toContain("versions.findDraftForUpdate");
    expect(store.calls).not.toContain("rules.replaceAll");
    expect(store.configChanges).toEqual([]);
    const scope = { workspaceId: WORKSPACE_ID, userId: USER_ID };
    expect(transaction.workspacesSeen).toEqual([scope, scope]);
    expect(slots.held).toEqual([]);
  });

  it("accepts a bundle of exactly 262144 bytes", async () => {
    const { validateDraft, answer, store, draft } = setup();
    answer((policy) => validAnswerFor(policy, { bytes: new Uint8Array(MAX_BYTES) }));

    await validateDraft.execute(INPUT);

    expect(store.bundles.get(draft.id.value)?.bytes).toHaveLength(MAX_BYTES);
  });

  it("warns when no rule can block, after the warnings of S2 in its order", async () => {
    const { validateDraft, answer } = setup([
      aRuleInput({ ruleKey: "aa", action: RuleActions.LOG_ONLY }),
      aRuleInput({ ruleKey: "bb", action: RuleActions.ALLOW }),
      aRuleInput({ ruleKey: "off", isEnabled: false }),
    ]);
    answer((policy) => ({
      ...validAnswerFor(policy),
      warnings: [
        problem("bb", PolicyWarnings.ALLOW_HAS_NO_EFFECT),
        problem("aa", PolicyWarnings.UNGUARDED_ARGUMENT, 1, 7),
      ],
    }));

    const result = await validateDraft.execute(INPUT);

    expect(result.warnings).toStrictEqual([
      { code: PolicyWarnings.ALLOW_HAS_NO_EFFECT, ruleKey: "bb", line: null, column: null },
      { code: PolicyWarnings.UNGUARDED_ARGUMENT, ruleKey: "aa", line: 1, column: 7 },
      { code: PolicyWarnings.NO_ENFORCING_RULE, ruleKey: null, line: null, column: null },
    ]);
  });

  it("warns when an enabled rule needs approval", async () => {
    const approval = { action: RuleActions.REQUIRE_APPROVAL, approvalRoute: "db-owners" };
    const { validateDraft, answer } = setup([
      aRuleInput({ ruleKey: "ask", ...approval }),
      aRuleInput({ ruleKey: "off", isEnabled: false, ...approval }),
    ]);
    answer((policy) => validAnswerFor(policy));

    const result = await validateDraft.execute(INPUT);

    expect(result.warnings).toStrictEqual([
      {
        code: PolicyWarnings.APPROVALS_NOT_AVAILABLE,
        ruleKey: "ask",
        line: null,
        column: null,
      },
    ]);
  });
});

describe("ValidateDraft: one report for every validation", () => {
  const SECONDS = 2;
  const BEFORE_THE_DRAFT = { versionNo: null, ruleCount: null, durationMs: 0 };

  function aReport(change: Partial<IValidationReport>): IValidationReport {
    return {
      requestId: REQUEST_ID,
      workspaceId: WORKSPACE_ID.value,
      versionNo: 3,
      ruleCount: 3,
      problemCount: 0,
      durationMs: SECONDS * 1000,
      errorCode: null,
      answerProblem: null,
      ...change,
    };
  }

  // The clock moves while S2 works, so the duration is the difference of two readings.
  function aSlowSetup(rules: readonly IPolicyRuleInput[] = RULES) {
    const context = setup(rules);
    context.validator.duringNextCall(() => {
      context.clock.advanceSeconds(SECONDS);
      return Promise.resolve();
    });
    return context;
  }

  function assertReported(
    { reporter }: ReturnType<typeof setup>,
    change: Partial<IValidationReport>,
  ): void {
    expect(reporter.reports).toStrictEqual([aReport(change)]);
    expect(JSON.stringify(reporter.reports)).not.toMatch(LEAKED);
  }

  it("reports a valid draft with the number of its warnings", async () => {
    const context = aSlowSetup([
      aRuleInput({ ruleKey: "aa", action: RuleActions.ALLOW, expression: PRIVATE_EXPRESSION }),
      aRuleInput({ ruleKey: "off", isEnabled: false }),
    ]);
    context.answer((policy) => ({
      ...validAnswerFor(policy),
      warnings: [
        problem("aa", PolicyWarnings.ALLOW_HAS_NO_EFFECT),
        problem("aa", PolicyWarnings.UNGUARDED_ARGUMENT),
      ],
    }));

    await context.validateDraft.execute(INPUT);

    assertReported(context, { ruleCount: 1, problemCount: 3 });
  });

  it("reports refused rules with the number of errors", async () => {
    const context = aSlowSetup();
    context.answer(() =>
      refusalOf(
        [
          problem("beta", RuleProblems.SYNTAX),
          problem("alpha", RuleProblems.UNKNOWN_FIELD),
          problem("gamma", RuleProblems.TOO_COMPLEX),
        ],
        [problem("beta", PolicyWarnings.ALLOW_HAS_NO_EFFECT)],
      ),
    );

    await rejectionOf(context.validateDraft.execute(INPUT));

    assertReported(context, { problemCount: 3, errorCode: ErrorCodes.RULE_INVALID });
  });

  it("reports a validation without a free slot", async () => {
    const context = setup();
    context.slots.isFull = true;

    await rejectionOf(context.validateDraft.execute(INPUT));

    assertReported(context, { ...BEFORE_THE_DRAFT, errorCode: ErrorCodes.RATE_LIMITED });
  });

  it("reports a rate limited validation", async () => {
    const context = setup();
    for (let i = 0; i < 10; i += 1) {
      await context.rateLimiter.hit(INPUT);
    }

    await rejectionOf(context.validateDraft.execute(INPUT));

    assertReported(context, { ...BEFORE_THE_DRAFT, errorCode: ErrorCodes.RATE_LIMITED });
  });

  it("reports a validation without a draft", async () => {
    const context = setup();
    context.store.versions.clear();

    await rejectionOf(context.validateDraft.execute(INPUT));

    assertReported(context, { ...BEFORE_THE_DRAFT, errorCode: ErrorCodes.NOT_FOUND });
  });

  it("reports a draft without an enabled rule, with no rule counted", async () => {
    const context = setup([aRuleInput({ isEnabled: false })]);

    await rejectionOf(context.validateDraft.execute(INPUT));

    expect(context.reporter.reports).toHaveLength(1);
    expect(context.reporter.reports[0]).toMatchObject({
      versionNo: 3,
      ruleCount: 0,
      errorCode: ErrorCodes.RULE_INVALID,
      answerProblem: null,
    });
  });

  it.each([
    ["S2 times out", PoliciesErrors.validationTooSlow()],
    ["S2 is unreachable", PoliciesErrors.policyEngineUnavailable()],
  ])("reports that %s", async (_name, failure) => {
    const context = aSlowSetup();
    context.validator.willFail(failure);

    await rejectionOf(context.validateDraft.execute(INPUT));

    assertReported(context, { errorCode: ErrorCodes.DEPENDENCY_UNAVAILABLE });
  });

  it("reports why an answer of S2 was not trusted", async () => {
    const context = aSlowSetup();
    context.answer((policy) => validAnswerFor(policy, { statedHash: OTHER_HASH }));

    await rejectionOf(context.validateDraft.execute(INPUT));

    assertReported(context, {
      errorCode: ErrorCodes.DEPENDENCY_UNAVAILABLE,
      answerProblem: PolicyAnswerProblems.BUNDLE_HASH,
    });
  });

  it("reports a draft that changed during the check", async () => {
    const context = setup();
    context.validator.duringNextCall(async () => {
      context.clock.advanceSeconds(SECONDS);
      await context.editDraft();
    });
    context.answer((policy) => validAnswerFor(policy));

    await rejectionOf(context.validateDraft.execute(INPUT));

    assertReported(context, { errorCode: ErrorCodes.VERSION_CONFLICT });
  });

  it("reports an unexpected error of the validator as internal, and passes it on", async () => {
    const context = aSlowSetup();
    const failure = new Error(PRIVATE_EXPRESSION);
    context.validator.willFail(failure);

    await expect(context.validateDraft.execute(INPUT)).rejects.toBe(failure);

    assertReported(context, { errorCode: ErrorCodes.INTERNAL });
  });

  it("reports a rate limiter that cannot count", async () => {
    const context = setup();
    const failure = new Error("the limiter cannot count");
    context.rateLimiter.failWith(failure);

    await expect(context.validateDraft.execute(INPUT)).rejects.toBe(failure);

    assertReported(context, { ...BEFORE_THE_DRAFT, errorCode: ErrorCodes.INTERNAL });
  });
});
