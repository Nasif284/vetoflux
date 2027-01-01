import { ErrorCodes, ErrorRules, type ErrorRule } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { aRuleInput } from "../../../../../test/builders/policy-draft.builder.ts";
import { InMemoryPoliciesStore } from "../../../../../test/fakes/policies/repositories/in-memory-policies-store.ts";
import { InMemoryPoliciesTransaction } from "../../../../../test/fakes/policies/services/in-memory-policies-transaction.ts";
import { RecordingPublicationReporter } from "../../../../../test/fakes/policies/services/recording-publication-reporter.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { rejectionOf } from "../../../../../test/unit/domain-failure.ts";
import { jsonText } from "../../../../../test/unit/json-text.ts";
import { UNSAFE_CHARACTERS } from "../../../../../test/unit/unsafe-characters.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { PolicyStatuses } from "../../domain/enums/policy-status.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import type { IPoliciesTransaction } from "../ports/services/policies-transaction.port.ts";
import type { IPublicationReport } from "../ports/services/publication-reporter.port.ts";
import type {
  IPublishDraft,
  IPublishDraftInput,
} from "../ports/use-cases/publish-draft.use-case.port.ts";
import type { IPolicyRuleInput } from "../ports/use-cases/update-draft.use-case.port.ts";
import { PublishDraftUseCase } from "./publish-draft.use-case.ts";

const T0 = new Date("2026-12-31T10:00:00Z");
const T1 = new Date("2026-12-31T11:00:00Z");
const IP = "198.51.100.9";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const REQUEST_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99";
const NOTE = "private-note: raised the limit.\n\tAsked by support.";
// Markers that no event or report may carry.
const LEAKED = /private/;

// By priority, then key: off (disabled), alpha, beta, gamma.
const RULES: IPolicyRuleInput[] = [
  aRuleInput({ ruleKey: "gamma", priority: 30 }),
  aRuleInput({
    ruleKey: "beta",
    priority: 20,
    expression: 'args.customer == "private-customer"',
    agentMessage: "private-agent-message",
  }),
  aRuleInput({ ruleKey: "alpha", priority: 20 }),
  aRuleInput({ ruleKey: "off", priority: 1, isEnabled: false }),
];

const INPUT: IPublishDraftInput = {
  workspaceId: WORKSPACE_ID,
  userId: USER_ID,
  ip: IP,
  requestId: REQUEST_ID,
  version: 1,
  changeNote: NOTE,
};

interface ISetupOptions {
  withDraft?: boolean;
  withPublished?: boolean;
  validated?: boolean;
}

function setup({ withDraft = true, withPublished = true, validated = true }: ISetupOptions = {}) {
  const store = new InMemoryPoliciesStore();
  const transaction = new InMemoryPoliciesTransaction(store);
  const reporter = new RecordingPublicationReporter();
  const clock = new FixedClock(T1);
  const publishWith = (used: IPoliciesTransaction): IPublishDraft =>
    new PublishDraftUseCase({ transaction: used, reporter, clock });
  const seed = { workspaceId: WORKSPACE_ID, createdBy: USER_ID, at: T0 };
  const oldId = withPublished
    ? store.seedVersion({ ...seed, versionNo: 1, status: PolicyStatuses.PUBLISHED }).id.value
    : "";
  const draftId = withDraft
    ? store.seedVersion({ ...seed, versionNo: 2, status: PolicyStatuses.DRAFT, rules: RULES }).id
        .value
    : "";
  if (withDraft && validated) {
    store.markValidated(WORKSPACE_ID, T0);
  }

  function assertOldPolicyStands(): void {
    expect(store.versions.get(oldId)?.status).toBe(PolicyStatuses.PUBLISHED);
    expect(store.activeVersions.get(WORKSPACE_ID.value)).toBe(oldId);
    expect(store.publications).toEqual([]);
    expect(store.configVersion).toBe(0n);
    expect(store.configChanges).toEqual([]);
  }

  function assertUntouched(): void {
    const draft = store.versions.get(draftId);
    expect(draft?.status).toBe(PolicyStatuses.DRAFT);
    expect(draft?.changeNote).toBeNull();
    expect(draft?.publishedAt).toBeNull();
    assertOldPolicyStands();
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

  return {
    store,
    transaction,
    reporter,
    clock,
    publishWith,
    publishDraft: publishWith(transaction),
    oldId,
    draftId,
    assertOldPolicyStands,
    assertUntouched,
    editDraft,
  };
}

function aReport(change: Partial<IPublicationReport> = {}): IPublicationReport {
  return {
    requestId: REQUEST_ID,
    workspaceId: WORKSPACE_ID.value,
    versionNo: 2,
    ruleCount: 3,
    durationMs: 0,
    errorCode: null,
    ...change,
  };
}

function assertOneReport(
  { reporter }: ReturnType<typeof setup>,
  change: Partial<IPublicationReport> = {},
): void {
  expect(reporter.reports).toStrictEqual([aReport(change)]);
  expect(JSON.stringify(reporter.reports)).not.toMatch(LEAKED);
}

const BEFORE_THE_DRAFT = { versionNo: null, ruleCount: null };

describe("PublishDraft: the change note is checked first", () => {
  const refused: [string, string, ErrorRule][] = [
    ["an empty change note", "", ErrorRules.LENGTH],
    ["a blank change note", " \t\r\n ", ErrorRules.LENGTH],
    ["a change note of 1001 characters", "a".repeat(1001), ErrorRules.LENGTH],
    ...UNSAFE_CHARACTERS.map(([label, character]): [string, string, ErrorRule] => [
      `a change note with ${label}`,
      `Raised${character}limit`,
      ErrorRules.NO_CONTROL_CHARACTERS,
    ]),
  ];

  it.each(refused)("refuses %s before any repository call", async (_name, changeNote, rule) => {
    const context = setup();

    const error = await rejectionOf(context.publishDraft.execute({ ...INPUT, changeNote }));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toStrictEqual([{ field: "changeNote", rule }]);
    expect(context.store.calls).toEqual([]);
    context.assertUntouched();
    assertOneReport(context, { ...BEFORE_THE_DRAFT, errorCode: ErrorCodes.VALIDATION_FAILED });
  });
});

describe("PublishDraft: refusals", () => {
  it("answers draftNotFound when there is no draft", async () => {
    const context = setup({ withDraft: false });

    const error = await rejectionOf(context.publishDraft.execute(INPUT));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
    context.assertOldPolicyStands();
    assertOneReport(context, { ...BEFORE_THE_DRAFT, errorCode: ErrorCodes.NOT_FOUND });
  });

  it("never publishes another workspace's draft", async () => {
    const context = setup();

    const error = await rejectionOf(
      context.publishDraft.execute({ ...INPUT, workspaceId: OTHER_WORKSPACE_ID }),
    );

    expect(error.message).toBe(PoliciesErrors.draftNotFound().message);
    context.assertUntouched();
    assertOneReport(context, {
      ...BEFORE_THE_DRAFT,
      workspaceId: OTHER_WORKSPACE_ID.value,
      errorCode: ErrorCodes.NOT_FOUND,
    });
  });

  it("refuses another draft version than the current one", async () => {
    const context = setup();

    const error = await rejectionOf(context.publishDraft.execute({ ...INPUT, version: 2 }));

    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    expect(error.message).toBe(PoliciesErrors.versionConflict().message);
    context.assertUntouched();
    assertOneReport(context, { ruleCount: null, errorCode: ErrorCodes.VERSION_CONFLICT });
  });

  it("answers versionConflict, not draftNotValidated, for an unvalidated other version", async () => {
    const context = setup({ validated: false });

    const error = await rejectionOf(context.publishDraft.execute({ ...INPUT, version: 2 }));

    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    context.assertUntouched();
  });

  it("refuses a draft that was never validated", async () => {
    const context = setup({ validated: false });

    const error = await rejectionOf(context.publishDraft.execute(INPUT));

    expect(error.code).toBe(ErrorCodes.DRAFT_NOT_VALIDATED);
    expect(error.message).toBe(PoliciesErrors.draftNotValidated().message);
    context.assertUntouched();
    assertOneReport(context, { ruleCount: null, errorCode: ErrorCodes.DRAFT_NOT_VALIDATED });
  });

  it("refuses a draft that was edited after validation", async () => {
    const context = setup();
    await context.editDraft();

    const error = await rejectionOf(context.publishDraft.execute({ ...INPUT, version: 2 }));

    expect(error.code).toBe(ErrorCodes.DRAFT_NOT_VALIDATED);
    context.assertUntouched();
    assertOneReport(context, { ruleCount: null, errorCode: ErrorCodes.DRAFT_NOT_VALIDATED });
  });
});

describe("PublishDraft: success", () => {
  it("writes in the lock order, with the publication after the draft and the event last", async () => {
    const { publishDraft, store, transaction } = setup();

    await publishDraft.execute(INPUT);

    expect(store.calls).toEqual([
      "versions.findDraftForUpdate",
      "rules.listOf",
      "versions.supersedePublished",
      "versions.publishDraft",
      "activePolicies.activate",
      "configPublications.request",
      "configChanges.record",
    ]);
    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(USER_ID.value);
  });

  it("publishes the draft, supersedes the old version and requests one publication", async () => {
    const { publishDraft, store, oldId, draftId } = setup();

    await publishDraft.execute(INPUT);

    const published = store.versions.get(draftId);
    expect(published?.status).toBe(PolicyStatuses.PUBLISHED);
    expect(published?.changeNote?.value).toBe(NOTE);
    expect(published?.publishedBy?.value).toBe(USER_ID.value);
    expect(published?.publishedAt).toEqual(T1);
    expect(published?.version).toBe(1);
    expect(store.versions.get(oldId)?.status).toBe(PolicyStatuses.SUPERSEDED);
    expect(store.activeVersions.get(WORKSPACE_ID.value)).toBe(draftId);
    expect(store.publications).toEqual([
      { reason: ConfigPublicationReasons.POLICY_PUBLISHED, configVersion: 1n },
    ]);
  });

  it("answers the published version with its rules by priority, then key", async () => {
    const { publishDraft, draftId } = setup();

    const { rules, ...version } = await publishDraft.execute(INPUT);

    expect(version).toStrictEqual({
      id: draftId,
      versionNo: 2,
      status: PolicyStatuses.PUBLISHED,
      version: 1,
      basedOnVersionNo: null,
      changeNote: NOTE,
      validatedAt: T0,
      publishedAt: T1,
      publishedBy: USER_ID.value,
      createdAt: T0,
      updatedAt: T1,
    });
    expect(rules.map((rule) => rule.ruleKey)).toEqual(["off", "alpha", "beta", "gamma"]);
  });

  it("publishes the first version when nothing was published before", async () => {
    const context = setup({ withPublished: false });

    await context.publishDraft.execute(INPUT);

    expect(context.store.versions.get(context.draftId)?.status).toBe(PolicyStatuses.PUBLISHED);
    expect(context.store.activeVersions.get(WORKSPACE_ID.value)).toBe(context.draftId);
    expect(context.store.publications).toHaveLength(1);
    expect(context.store.configChanges).toHaveLength(1);
    assertOneReport(context);
  });

  it("accepts a change note of 1000 code points", async () => {
    const { publishDraft } = setup();
    const changeNote = "\u{1F600}".repeat(1000);

    const published = await publishDraft.execute({ ...INPUT, changeNote });

    expect(published.changeNote).toBe(changeNote);
  });

  it("writes policy.published with version number, person and config version, and no rule text", async () => {
    const { publishDraft, store, draftId } = setup();
    store.configVersion = 41n;

    await publishDraft.execute(INPUT);

    expect(store.configChanges).toStrictEqual([
      {
        workspaceId: WORKSPACE_ID,
        eventType: ConfigChangeEventTypes.PUBLISHED,
        entityType: ConfigChangeEntityTypes.POLICY,
        entityId: draftId,
        entityNameAtEvent: "v2",
        actorUserId: USER_ID,
        actorIp: IP,
        changedFields: [],
        summary: "Policy published.",
        occurredAt: T1,
        configVersion: 42n,
        policyVersionNo: 2,
      },
    ]);
    expect(jsonText(store.configChanges)).not.toMatch(LEAKED);
  });
});

describe("PublishDraft: all or nothing", () => {
  it.each(["activePolicies", "configPublications", "configChanges"] as const)(
    "a failure in %s leaves the old policy active and writes no event",
    async (repository) => {
      const context = setup();
      context.transaction.repositories[repository].failWith(new Error("write failed"));

      await expect(context.publishDraft.execute(INPUT)).rejects.toThrow("write failed");

      context.assertUntouched();
      assertOneReport(context, { errorCode: ErrorCodes.INTERNAL });
    },
  );

  it("two publishes at once: one wins, one gets 404, one config version is used", async () => {
    const { publishDraft, store, reporter } = setup();

    const [first, second] = await Promise.allSettled([
      publishDraft.execute(INPUT),
      publishDraft.execute(INPUT),
    ]);

    expect(first.status).toBe("fulfilled");
    expect(second).toMatchObject({
      status: "rejected",
      reason: { code: ErrorCodes.NOT_FOUND, message: PoliciesErrors.draftNotFound().message },
    });
    expect(store.configVersion).toBe(1n);
    expect(store.publications).toHaveLength(1);
    expect(store.configChanges).toHaveLength(1);
    expect(reporter.reports.map((report) => report.errorCode)).toEqual([
      null,
      ErrorCodes.NOT_FOUND,
    ]);
  });
});

describe("PublishDraft: one report for every publish", () => {
  it("reports a published draft with the number of its enabled rules", async () => {
    const context = setup();

    await context.publishDraft.execute(INPUT);

    assertOneReport(context);
  });

  it("reports how long the publish took", async () => {
    const { transaction, clock, publishWith, reporter } = setup();
    const slow = publishWith({
      asWorkspace: (scope, work) => {
        clock.advanceSeconds(2);
        return transaction.asWorkspace(scope, work);
      },
    });

    await slow.execute(INPUT);

    expect(reporter.reports).toStrictEqual([aReport({ durationMs: 2000 })]);
  });

  it("reports a transaction that cannot start as internal, and passes the error on", async () => {
    const context = setup();
    const broken = context.publishWith({
      asWorkspace: () => Promise.reject(new Error("database down")),
    });

    await expect(broken.execute(INPUT)).rejects.toThrow("database down");

    assertOneReport(context, { ...BEFORE_THE_DRAFT, errorCode: ErrorCodes.INTERNAL });
  });
});
