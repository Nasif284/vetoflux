import { sha256 } from "@vetoflux/crypto";
import { decodeConfigChanged } from "@vetoflux/events";
import { ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import type { IPolicyRepositories } from "../../../../src/modules/policies/application/ports/services/policies-transaction.port.ts";
import { PolicyVersion } from "../../../../src/modules/policies/domain/entities/policy-version.entity.ts";
import { ConfigChangeEntityTypes } from "../../../../src/modules/policies/domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../../../src/modules/policies/domain/enums/config-change-event-type.enum.ts";
import { PolicyStatuses } from "../../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { RuleActions } from "../../../../src/modules/policies/domain/enums/rule-action.enum.ts";
import { ChangeNote } from "../../../../src/modules/policies/domain/value-objects/change-note.value-object.ts";
import { CompiledPolicy } from "../../../../src/modules/policies/domain/value-objects/compiled-policy.value-object.ts";
import { PolicyVersionNo } from "../../../../src/modules/policies/domain/value-objects/policy-version-no.value-object.ts";
import { PrismaPoliciesTransaction } from "../../../../src/modules/policies/infrastructure/services/prisma/prisma-policies-transaction.ts";
import { ConfigPublicationReasons } from "../../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { rejectionOf } from "../../../unit/domain-failure.ts";
import {
  requireUrl,
  rowId,
  USER_A,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../../upstreams/upstreams-seed.ts";
import {
  aRule,
  BUNDLE,
  LATER,
  NOW,
  publishDraft,
  SCOPE_A,
  SCOPE_B,
  seedPolicyTenants,
  seedVersion,
  storeBundle,
  versionId,
} from "../policies-seed.ts";

const TEMPLATE_ID = "0193f5a0-0000-7000-8000-000000000001";

describe("PrismaPoliciesTransaction and its repositories", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let transaction: PrismaPoliciesTransaction;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    const app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 4 });
    clients.push(admin, app);
    transaction = new PrismaPoliciesTransaction(app, { newId: () => rowId(900) });
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedPolicyTenants(admin);
  });

  function inA<T>(work: (repositories: IPolicyRepositories) => Promise<T>): Promise<T> {
    return transaction.asWorkspace(SCOPE_A, work);
  }

  function inB<T>(work: (repositories: IPolicyRepositories) => Promise<T>): Promise<T> {
    return transaction.asWorkspace(SCOPE_B, work);
  }

  function createDraft(n: number, scope = SCOPE_A): Promise<PolicyVersion> {
    return transaction.asWorkspace(scope, ({ versions }) =>
      versions.insertDraft({
        id: versionId(n),
        workspaceId: scope.workspaceId,
        createdBy: scope.userId,
        now: NOW,
      }),
    );
  }

  describe("versions", () => {
    it("numbers the versions of each workspace from 1", async () => {
      const first = await createDraft(1);
      await publishDraft(admin, WORKSPACE_A, first.id);
      const second = await createDraft(2);
      const other = await createDraft(3, SCOPE_B);

      expect([first, second, other].map((version) => version.versionNo.value)).toEqual([1, 2, 1]);
    });

    it("never reuses the number of a discarded draft", async () => {
      const discarded = await createDraft(1);
      discarded.discard(LATER);
      await inA(({ versions }) => versions.updateDraft(discarded));

      expect((await createDraft(2)).versionNo.value).toBe(2);
    });

    it("refuses a second draft with VF_DRAFT_EXISTS and no database text", async () => {
      await createDraft(1);

      const error = await rejectionOf(createDraft(2));

      expect(error.code).toBe(ErrorCodes.DRAFT_EXISTS);
      expect(error.cause).toBeUndefined();
    });

    it("reads back every field of a new draft", async () => {
      const created = await createDraft(1);

      const stored = await inA(({ versions }) => versions.findDraft(SCOPE_A.workspaceId));

      expect(stored).toMatchObject({
        id: created.id,
        workspaceId: SCOPE_A.workspaceId,
        versionNo: created.versionNo,
        status: PolicyStatuses.DRAFT,
        basedOn: null,
        changeNote: null,
        validatedAt: null,
        publishedBy: null,
        publishedAt: null,
        createdBy: SCOPE_A.userId,
        createdAt: NOW,
        updatedAt: NOW,
        version: 1,
      });
    });

    it("saves the base, the version counter and the time of an edit", async () => {
      const base = await createDraft(1);
      await publishDraft(admin, WORKSPACE_A, base.id);
      const source = await inA(({ versions }) => versions.findById(SCOPE_A.workspaceId, base.id));
      const draft = await createDraft(2);
      if (source === null) {
        throw new Error("test setup: the published version was not found");
      }
      draft.basedOnVersion(source);
      draft.recordEdit(LATER);

      await inA(({ versions }) => versions.updateDraft(draft));

      const stored = await inA(({ versions }) => versions.findDraftForUpdate(SCOPE_A.workspaceId));
      expect(stored?.basedOn?.versionNo.value).toBe(1);
      expect(stored?.version).toBe(3);
      expect(stored?.updatedAt).toEqual(LATER);
    });

    it("an edit removes the compiled bundle, its hash and the validation time", async () => {
      const { id } = await createDraft(1);
      await storeBundle(admin, id);
      const draft = await inA(({ versions }) => versions.findDraft(SCOPE_A.workspaceId));
      expect(draft?.validatedAt).toEqual(NOW);

      draft?.recordEdit(LATER);
      await inA(async ({ versions }) => {
        if (draft !== null) {
          await versions.updateDraft(draft);
        }
      });

      const rows = await admin.$queryRaw<{ cleared: boolean }[]>`
        SELECT compiled_bundle IS NULL AND bundle_hash IS NULL AND validated_at IS NULL AS cleared
        FROM policy_versions`;
      expect(rows).toEqual([{ cleared: true }]);
    });

    it("discarding a validated draft keeps its bundle", async () => {
      const { id } = await createDraft(1);
      await storeBundle(admin, id);

      await inA(async ({ versions }) => {
        const draft = await versions.findDraftForUpdate(SCOPE_A.workspaceId);
        draft?.discard(LATER);
        if (draft !== null) {
          await versions.updateDraft(draft);
        }
      });

      const rows = await admin.$queryRaw<{ status: string; kept: boolean }[]>`
        SELECT status, compiled_bundle IS NOT NULL AS kept FROM policy_versions`;
      expect(rows).toEqual([{ status: PolicyStatuses.DISCARDED, kept: true }]);
    });

    it("refuses to save over a version that is no longer a draft", async () => {
      const draft = await createDraft(1);
      await publishDraft(admin, WORKSPACE_A, draft.id);
      draft.recordEdit(LATER);

      await expect(inA(({ versions }) => versions.updateDraft(draft))).rejects.toThrow(
        "The policy draft to update was not found.",
      );
    });

    it("workspace B never sees or changes a version of workspace A", async () => {
      const draft = await createDraft(1);

      const seen = await inB(async ({ versions }) => [
        await versions.findById(SCOPE_A.workspaceId, draft.id),
        await versions.findById(SCOPE_B.workspaceId, draft.id),
        await versions.findByNumber(SCOPE_A.workspaceId, PolicyVersionNo.create(1)),
        await versions.findDraft(SCOPE_A.workspaceId),
        await versions.findDraftForUpdate(SCOPE_A.workspaceId),
      ]);
      draft.recordEdit(LATER);

      expect(seen).toEqual([null, null, null, null, null]);
      await expect(inB(({ versions }) => versions.updateDraft(draft))).rejects.toThrow(
        "The policy draft to update was not found.",
      );
    });
  });

  describe("saveValidation", () => {
    const bytes = new Uint8Array([9, 8, 7]);
    const refused = /policy draft/i;
    const untouched = { bundle: null, hash: null, validatedAt: null };

    function compiled(): CompiledPolicy {
      return CompiledPolicy.create(bytes, sha256(bytes));
    }

    function validated(draft: PolicyVersion): PolicyVersion {
      return PolicyVersion.restore({
        id: draft.id,
        workspaceId: draft.workspaceId,
        versionNo: draft.versionNo,
        status: draft.status,
        basedOn: draft.basedOn,
        changeNote: draft.changeNote,
        validatedAt: LATER,
        publishedBy: draft.publishedBy,
        publishedAt: draft.publishedAt,
        createdBy: draft.createdBy,
        createdAt: draft.createdAt,
        updatedAt: LATER,
        version: draft.version,
      });
    }

    async function changeDraft(change: (draft: PolicyVersion) => void): Promise<void> {
      await inA(async ({ versions }) => {
        const draft = await versions.findDraftForUpdate(SCOPE_A.workspaceId);
        if (draft === null) {
          throw new Error("test setup: no draft to change");
        }
        change(draft);
        await versions.updateDraft(draft);
      });
    }

    function storedRows() {
      return admin.$queryRaw<
        {
          bundle: Uint8Array | null;
          hash: Uint8Array | null;
          validatedAt: Date | null;
          updatedAt: Date;
          version: number;
        }[]
      >`
        SELECT compiled_bundle AS bundle, bundle_hash AS hash, validated_at AS "validatedAt",
          updated_at AS "updatedAt", version
        FROM policy_versions ORDER BY version_no`;
    }

    it("stores the bundle, hash and times of the draft and keeps its version", async () => {
      const draft = await createDraft(1);

      await inA(({ versions }) => versions.saveValidation(validated(draft), compiled()));

      const [row] = await storedRows();
      expect(new Uint8Array(row?.bundle ?? [])).toEqual(bytes);
      expect(new Uint8Array(row?.hash ?? [])).toEqual(new Uint8Array(sha256(bytes)));
      expect(row).toMatchObject({ validatedAt: LATER, updatedAt: LATER, version: 1 });
    });

    it("replaces the bundle of a draft that was validated before", async () => {
      const draft = await createDraft(1);
      await storeBundle(admin, draft.id);

      await inA(({ versions }) => versions.saveValidation(validated(draft), compiled()));

      const [row] = await storedRows();
      expect(new Uint8Array(row?.bundle ?? [])).toEqual(bytes);
      expect(row?.validatedAt).toEqual(LATER);
    });

    it("stores nothing when the draft was edited since", async () => {
      const draft = await createDraft(1);
      await changeDraft((current) => {
        current.recordEdit(NOW);
      });

      await expect(
        inA(({ versions }) => versions.saveValidation(validated(draft), compiled())),
      ).rejects.toThrow(refused);

      expect(await storedRows()).toMatchObject([{ ...untouched, updatedAt: NOW, version: 2 }]);
    });

    it("stores nothing when the draft was discarded, also not on the new draft", async () => {
      const draft = await createDraft(1);
      await changeDraft((current) => {
        current.discard(NOW);
      });
      await createDraft(2);

      await expect(
        inA(({ versions }) => versions.saveValidation(validated(draft), compiled())),
      ).rejects.toThrow(refused);

      expect(await storedRows()).toMatchObject([untouched, untouched]);
    });

    it("workspace B stores nothing on a draft of workspace A", async () => {
      const draft = await createDraft(1);

      await expect(
        inB(({ versions }) => versions.saveValidation(validated(draft), compiled())),
      ).rejects.toThrow(refused);

      expect(await storedRows()).toMatchObject([{ ...untouched, updatedAt: NOW }]);
    });
  });

  describe("reading versions", () => {
    async function seedHistory(): Promise<void> {
      const statuses = [
        PolicyStatuses.SUPERSEDED,
        PolicyStatuses.DISCARDED,
        PolicyStatuses.PUBLISHED,
        PolicyStatuses.DRAFT,
      ];
      for (const [index, status] of statuses.entries()) {
        const versionNo = index + 1;
        const id = versionId(versionNo);
        await seedVersion(admin, { workspaceId: WORKSPACE_A, id, versionNo, status });
      }
    }

    function listIn(run: typeof inA, scope: typeof SCOPE_A, page: number) {
      return run(({ versions }) =>
        versions.listPage(scope.workspaceId, Pagination.create(page, 3)),
      );
    }

    it("lists every status by page, newest first, with the total", async () => {
      await seedHistory();

      const first = await listIn(inA, SCOPE_A, 1);
      const second = await listIn(inA, SCOPE_A, 2);

      expect(first.items.map((item) => item.versionNo.value)).toEqual([4, 3, 2]);
      expect(second.items.map((item) => item.versionNo.value)).toEqual([1]);
      expect([first.totalItems, second.totalItems]).toEqual([4, 4]);
    });

    it("finds the version the workspace points at, and none before the first publish", async () => {
      const find = () => inA(({ versions }) => versions.findActive(SCOPE_A.workspaceId));
      const { id } = await createDraft(1);
      expect(await find()).toBeNull();

      await publishDraft(admin, WORKSPACE_A, id);
      await createDraft(2);

      expect((await find())?.id.value).toBe(id.value);
    });

    it("workspace B neither lists nor finds the versions of workspace A", async () => {
      await publishDraft(admin, WORKSPACE_A, (await createDraft(1)).id);

      const asked = await inB(({ versions }) => versions.findActive(SCOPE_A.workspaceId));
      const own = await inB(({ versions }) => versions.findActive(SCOPE_B.workspaceId));

      expect([asked, own]).toEqual([null, null]);
      expect(await listIn(inB, SCOPE_A, 1)).toEqual({ items: [], totalItems: 0 });
      expect(await listIn(inB, SCOPE_B, 1)).toEqual({ items: [], totalItems: 0 });
    });
  });

  describe("publishing", () => {
    const refused = "The policy draft to publish was not found.";

    async function validatedDraft(n: number): Promise<PolicyVersion> {
      const { id } = await createDraft(n);
      await storeBundle(admin, id);
      const draft = await inA(({ versions }) => versions.findDraft(SCOPE_A.workspaceId));
      if (draft === null) {
        throw new Error("test setup: no draft to publish");
      }
      return draft;
    }

    function published(draft: PolicyVersion): PolicyVersion {
      draft.publish({
        changeNote: ChangeNote.create("Why it changed"),
        publishedBy: SCOPE_A.userId,
        now: LATER,
      });
      return draft;
    }

    function statuses() {
      return admin.$queryRaw<{ no: number; status: string }[]>`
        SELECT version_no AS no, status FROM policy_versions ORDER BY version_no`;
    }

    it("stores note, person and time, and keeps the validated bytes", async () => {
      const draft = published(await validatedDraft(1));

      await inA(({ versions }) => versions.publishDraft(draft));

      const stored = await inA(({ versions }) => versions.findById(SCOPE_A.workspaceId, draft.id));
      expect(stored).toMatchObject({
        status: PolicyStatuses.PUBLISHED,
        changeNote: draft.changeNote,
        publishedBy: SCOPE_A.userId,
        publishedAt: LATER,
        updatedAt: LATER,
        validatedAt: NOW,
        version: 1,
      });
      const rows = await admin.$queryRaw<{ bundle: Uint8Array }[]>`
        SELECT compiled_bundle AS bundle FROM policy_versions`;
      expect(new Uint8Array(rows[0]?.bundle ?? [])).toEqual(BUNDLE);
    });

    it("refuses a draft that was edited since it was read, also when that edit was validated", async () => {
      const stale = await validatedDraft(1);
      await inA(async ({ versions }) => {
        const current = await versions.findDraftForUpdate(SCOPE_A.workspaceId);
        current?.recordEdit(NOW);
        if (current !== null) {
          await versions.updateDraft(current);
        }
      });
      await storeBundle(admin, stale.id);

      await expect(inA(({ versions }) => versions.publishDraft(published(stale)))).rejects.toThrow(
        refused,
      );

      expect(await statuses()).toEqual([{ no: 1, status: PolicyStatuses.DRAFT }]);
    });

    it("refuses a draft whose bundle is gone, whatever the caller believes", async () => {
      const draft = published(await validatedDraft(1));
      await admin.$executeRaw`
        UPDATE policy_versions
        SET compiled_bundle = NULL, bundle_hash = NULL, validated_at = NULL`;

      await expect(inA(({ versions }) => versions.publishDraft(draft))).rejects.toThrow(refused);
    });

    it("supersedes only the published version of this workspace", async () => {
      await publishDraft(admin, WORKSPACE_A, (await createDraft(1)).id);
      await publishDraft(admin, WORKSPACE_B, (await createDraft(2, SCOPE_B)).id);
      await createDraft(3);

      await inA(({ versions }) => versions.supersedePublished(SCOPE_A.workspaceId));
      await inA(({ versions }) => versions.supersedePublished(SCOPE_B.workspaceId));

      const rows = await admin.policyVersion.findMany({ orderBy: { id: "asc" } });
      expect(rows.map((row) => row.status)).toEqual([
        PolicyStatuses.SUPERSEDED,
        PolicyStatuses.PUBLISHED,
        PolicyStatuses.DRAFT,
      ]);
    });

    it("workspace B cannot publish or activate a version of workspace A", async () => {
      const draft = published(await validatedDraft(1));

      await expect(inB(({ versions }) => versions.publishDraft(draft))).rejects.toThrow(refused);
      await inA(({ versions }) => versions.publishDraft(draft));
      await expect(
        inB(({ activePolicies }) => activePolicies.activate(draft.id)),
      ).rejects.toThrow();

      expect(await admin.workspace.count({ where: { activePolicyVersionId: null } })).toBe(2);
    });

    it("activates a published version and refuses a draft", async () => {
      const draft = await validatedDraft(1);
      const activate = () => inA(({ activePolicies }) => activePolicies.activate(draft.id));

      await expect(activate()).rejects.toThrow();
      await inA(({ versions }) => versions.publishDraft(published(draft)));
      await activate();

      const active = await inA(({ activePolicies }) =>
        activePolicies.findActiveVersionId(SCOPE_A.workspaceId),
      );
      expect(active?.value).toBe(draft.id.value);
    });

    it("a requested publication names the version that is active by then", async () => {
      const draft = await validatedDraft(1);

      const configVersion = await inA(async (repositories) => {
        await repositories.versions.publishDraft(published(draft));
        await repositories.activePolicies.activate(draft.id);
        return repositories.configPublications.request(ConfigPublicationReasons.POLICY_PUBLISHED);
      });

      expect(await admin.configPublication.findMany()).toMatchObject([
        {
          workspaceId: WORKSPACE_A,
          configVersion,
          policyVersionId: draft.id.value,
          reason: ConfigPublicationReasons.POLICY_PUBLISHED,
        },
      ]);
    });
  });

  describe("rules", () => {
    it("replaces all rules and reads back every field", async () => {
      const { id } = await createDraft(1);
      const full = aRule(12, {
        name: "Ask first",
        description: "Two\nlines",
        priority: 7,
        expression: 'tool.name == "ünïcode"',
        action: RuleActions.REQUIRE_APPROVAL,
        approvalRoute: "finance-team",
        agentMessage: "A person has to agree.",
        templateId: TEMPLATE_ID,
        isEnabled: false,
      });
      await inA(({ rules }) => rules.replaceAll(SCOPE_A.workspaceId, id, [aRule(10), aRule(11)]));

      await inA(({ rules }) => rules.replaceAll(SCOPE_A.workspaceId, id, [full]));

      const [stored, ...others] = await inA(({ rules }) => rules.listOf(SCOPE_A.workspaceId, id));
      expect(others).toEqual([]);
      expect(stored?.id).toBe(full.id);
      expect(stored?.hasSameContent(full)).toBe(true);
    });

    it("can empty a draft", async () => {
      const { id } = await createDraft(1);
      await inA(({ rules }) => rules.replaceAll(SCOPE_A.workspaceId, id, [aRule(10)]));

      await inA(({ rules }) => rules.replaceAll(SCOPE_A.workspaceId, id, []));

      expect(await inA(({ rules }) => rules.listOf(SCOPE_A.workspaceId, id))).toEqual([]);
    });

    it("stores 500 rules", async () => {
      const { id } = await createDraft(1);
      const many = Array.from({ length: 500 }, (_, index) => aRule(1000 + index));

      await inA(({ rules }) => rules.replaceAll(SCOPE_A.workspaceId, id, many));

      expect(await inA(({ rules }) => rules.listOf(SCOPE_A.workspaceId, id))).toHaveLength(500);
    });

    it("workspace B never reads or replaces a rule of workspace A", async () => {
      const { id } = await createDraft(1);
      await inA(({ rules }) => rules.replaceAll(SCOPE_A.workspaceId, id, [aRule(10)]));

      expect(await inB(({ rules }) => rules.listOf(SCOPE_A.workspaceId, id))).toEqual([]);
      await expect(
        inB(({ rules }) => rules.replaceAll(SCOPE_A.workspaceId, id, [aRule(11)])),
      ).rejects.toThrow(/row-level security|cannot change/);
      expect(await inA(({ rules }) => rules.listOf(SCOPE_A.workspaceId, id))).toHaveLength(1);
    });
  });

  describe("active policy", () => {
    it("is null before the first publish and then names the active version", async () => {
      const find = () =>
        inA(({ activePolicies }) => activePolicies.findActiveVersionId(SCOPE_A.workspaceId));
      const { id } = await createDraft(1);
      expect(await find()).toBeNull();

      await publishDraft(admin, WORKSPACE_A, id);

      expect((await find())?.value).toBe(id.value);
    });
  });

  describe("config changes", () => {
    it("stores the event with the number of the policy version", async () => {
      await inA(({ configChanges }) =>
        configChanges.record({
          workspaceId: SCOPE_A.workspaceId,
          eventType: ConfigChangeEventTypes.DRAFT_CREATED,
          entityType: ConfigChangeEntityTypes.POLICY,
          entityId: rowId(1),
          entityNameAtEvent: "v7",
          actorUserId: SCOPE_A.userId,
          actorIp: "203.0.113.7",
          changedFields: [],
          summary: "Policy draft created.",
          occurredAt: NOW,
          configVersion: 0n,
          policyVersionNo: 7,
        }),
      );

      const rows = await admin.$queryRaw<{ id: string; eventType: string; payload: Uint8Array }[]>`
        SELECT id::text AS id, event_type AS "eventType", payload FROM outbox_events`;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: rowId(900), eventType: "policy.draft_created" });
      expect(decodeConfigChanged(new Uint8Array(rows[0]?.payload ?? []))).toEqual({
        changeType: "policy.draft_created",
        entityType: "policy",
        entityId: rowId(1),
        entityNameAtEvent: "v7",
        actorUserId: USER_A,
        actorIp: "203.0.113.7",
        changedFields: [],
        summary: "Policy draft created.",
        configVersion: 0n,
        policyVersionNo: 7,
      });
    });

    it("refuses an event for another workspace", async () => {
      await expect(
        inA(({ configChanges }) =>
          configChanges.record({
            workspaceId: SCOPE_B.workspaceId,
            eventType: ConfigChangeEventTypes.DRAFT_DISCARDED,
            entityType: ConfigChangeEntityTypes.POLICY,
            entityId: rowId(1),
            entityNameAtEvent: "v1",
            actorUserId: SCOPE_A.userId,
            actorIp: null,
            changedFields: [],
            summary: "Policy draft discarded.",
            occurredAt: NOW,
            configVersion: 0n,
            policyVersionNo: 1,
          }),
        ),
      ).rejects.toThrow(/row-level security/i);
    });
  });

  it("rolls everything back when the work fails", async () => {
    await expect(
      inA(async ({ versions }) => {
        await versions.insertDraft({
          id: versionId(1),
          workspaceId: SCOPE_A.workspaceId,
          createdBy: SCOPE_A.userId,
          now: NOW,
        });
        throw new Error("abort after the insert");
      }),
    ).rejects.toThrow("abort after the insert");

    expect(await admin.policyVersion.count()).toBe(0);
  });
});
