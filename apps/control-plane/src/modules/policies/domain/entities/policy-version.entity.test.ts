import { ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { PolicyStatuses, type PolicyStatus } from "../enums/policy-status.enum.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";
import { ChangeNote } from "../value-objects/change-note.value-object.ts";
import { PolicyVersionId } from "../value-objects/policy-version-id.value-object.ts";
import { PolicyVersionNo } from "../value-objects/policy-version-no.value-object.ts";
import { PolicyVersion } from "./policy-version.entity.ts";

const T0 = new Date("2026-12-31T10:00:00Z");
const T1 = new Date("2026-12-31T11:00:00Z");
const ID = PolicyVersionId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f10");
const SOURCE_ID = PolicyVersionId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f11");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

const NOT_DRAFTS = [PolicyStatuses.PUBLISHED, PolicyStatuses.SUPERSEDED, PolicyStatuses.DISCARDED];

function restored(status: PolicyStatus, id = ID, versionNo = 1): PolicyVersion {
  return PolicyVersion.restore({
    id,
    workspaceId: WORKSPACE_ID,
    versionNo: PolicyVersionNo.create(versionNo),
    status,
    basedOn: null,
    changeNote: ChangeNote.create("note"),
    validatedAt: T0,
    publishedBy: USER_ID,
    publishedAt: T0,
    createdBy: USER_ID,
    createdAt: T0,
    updatedAt: T0,
    version: 7,
  });
}

function draft(version = 1): PolicyVersion {
  return PolicyVersion.startDraft({
    id: ID,
    workspaceId: WORKSPACE_ID,
    versionNo: PolicyVersionNo.create(3),
    version,
    createdBy: USER_ID,
    now: T0,
  });
}

describe("PolicyVersion: a new draft", () => {
  it("is a draft at the given version with nothing validated or published", () => {
    const version = draft(5);

    expect(version.id.equals(ID)).toBe(true);
    expect(version.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(version.versionNo.value).toBe(3);
    expect(version.status).toBe(PolicyStatuses.DRAFT);
    expect(version.version).toBe(5);
    expect(version.basedOn).toBeNull();
    expect(version.changeNote).toBeNull();
    expect(version.validatedAt).toBeNull();
    expect(version.publishedBy).toBeNull();
    expect(version.publishedAt).toBeNull();
    expect(version.createdBy?.value).toBe(USER_ID.value);
    expect(version.createdAt).toEqual(T0);
    expect(version.updatedAt).toEqual(T0);
  });

  it("hands out copies of its dates", () => {
    const version = restored(PolicyStatuses.PUBLISHED);

    version.createdAt.setTime(0);
    version.updatedAt.setTime(0);
    version.validatedAt?.setTime(0);
    version.publishedAt?.setTime(0);

    expect(version.createdAt).toEqual(T0);
    expect(version.updatedAt).toEqual(T0);
    expect(version.validatedAt).toEqual(T0);
    expect(version.publishedAt).toEqual(T0);
  });
});

describe("PolicyVersion: based on another version", () => {
  it.each([PolicyStatuses.PUBLISHED, PolicyStatuses.SUPERSEDED])(
    "records a %s source without raising the version",
    (status) => {
      const version = draft();

      version.basedOnVersion(restored(status, SOURCE_ID, 2));

      expect(version.basedOn?.id.equals(SOURCE_ID)).toBe(true);
      expect(version.basedOn?.versionNo.value).toBe(2);
      expect(version.version).toBe(1);
    },
  );

  it.each([PolicyStatuses.DRAFT, PolicyStatuses.DISCARDED])(
    "answers versionNotFound for a %s source",
    (status) => {
      const version = draft();

      const error = thrownBy(() => {
        version.basedOnVersion(restored(status, SOURCE_ID, 2));
      });

      expect(error.code).toBe(ErrorCodes.NOT_FOUND);
      expect(error.message).toBe(PoliciesErrors.versionNotFound().message);
      expect(version.basedOn).toBeNull();
    },
  );
});

describe("PolicyVersion: editing and discarding", () => {
  it("refuses another version than the current one", () => {
    const version = draft();

    const error = thrownBy(() => {
      version.assertVersion(2);
    });

    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    expect(() => {
      version.assertVersion(1);
    }).not.toThrow();
  });

  it("drops the validation, raises the version and stamps the time on an edit", () => {
    const version = restored(PolicyStatuses.DRAFT);

    version.recordEdit(T1);

    expect(version.validatedAt).toBeNull();
    expect(version.version).toBe(8);
    expect(version.updatedAt).toEqual(T1);
    expect(version.createdAt).toEqual(T0);
  });

  it("is discarded with a new time and the same version", () => {
    const version = draft();

    version.discard(T1);

    expect(version.status).toBe(PolicyStatuses.DISCARDED);
    expect(version.updatedAt).toEqual(T1);
    expect(version.version).toBe(1);
  });

  it.each(NOT_DRAFTS)("never changes a %s version", (status) => {
    const version = restored(status);
    const source = restored(PolicyStatuses.PUBLISHED, SOURCE_ID, 2);
    const changes = [
      () => {
        version.recordEdit(T1);
      },
      () => {
        version.discard(T1);
      },
      () => {
        version.basedOnVersion(source);
      },
    ];

    for (const change of changes) {
      expect(thrownBy(change).message).toBe(PoliciesErrors.notADraft().message);
    }
    expect(version.status).toBe(status);
    expect(version.version).toBe(7);
    expect(version.validatedAt).toEqual(T0);
    expect(version.updatedAt).toEqual(T0);
    expect(version.basedOn).toBeNull();
  });
});

describe("PolicyVersion: recording a validation", () => {
  it.each(NOT_DRAFTS)("refuses to validate a %s version and leaves it as it was", (status) => {
    const version = restored(status);

    const error = thrownBy(() => {
      version.recordValidation(T1);
    });

    expect(error.message).toBe(PoliciesErrors.notADraft().message);
    expect(version.validatedAt).toEqual(T0);
    expect(version.updatedAt).toEqual(T0);
  });

  it("stamps both times on a draft without raising the version", () => {
    const version = draft();
    const now = new Date(T1.getTime());

    version.recordValidation(now);
    now.setTime(0);

    expect(version.validatedAt).toEqual(T1);
    expect(version.updatedAt).toEqual(T1);
    expect(version.createdAt).toEqual(T0);
    expect(version.version).toBe(1);
  });
});

describe("PolicyVersion: publishing", () => {
  const input = { changeNote: ChangeNote.create("Block DROP"), publishedBy: USER_ID, now: T1 };

  it.each(NOT_DRAFTS)("refuses to publish a %s version and leaves it as it was", (status) => {
    const version = restored(status);

    const error = thrownBy(() => {
      version.publish(input);
    });

    expect(error.code).toBe(ErrorCodes.INTERNAL);
    expect(error.message).toBe(PoliciesErrors.notADraft().message);
    expect(version.status).toBe(status);
    expect(version.changeNote?.value).toBe("note");
    expect(version.publishedAt).toEqual(T0);
    expect(version.updatedAt).toEqual(T0);
  });

  it("refuses a draft that was never validated, or was edited after validation", () => {
    const neverValidated = draft();
    const edited = draft();
    edited.recordValidation(T0);
    edited.recordEdit(T0);

    for (const version of [neverValidated, edited]) {
      const error = thrownBy(() => {
        version.publish(input);
      });

      expect(error.code).toBe(ErrorCodes.DRAFT_NOT_VALIDATED);
      expect(error.message).toBe(PoliciesErrors.draftNotValidated().message);
      expect(version.status).toBe(PolicyStatuses.DRAFT);
      expect(version.changeNote).toBeNull();
      expect(version.publishedBy).toBeNull();
      expect(version.publishedAt).toBeNull();
      expect(version.updatedAt).toEqual(T0);
    }
  });

  it("becomes published with note, person and time, at the same version", () => {
    const version = draft();
    version.recordValidation(T0);
    const now = new Date(T1.getTime());

    version.publish({ ...input, now });
    now.setTime(0);

    expect(version.status).toBe(PolicyStatuses.PUBLISHED);
    expect(version.changeNote?.value).toBe("Block DROP");
    expect(version.publishedBy?.value).toBe(USER_ID.value);
    expect(version.publishedAt).toEqual(T1);
    expect(version.updatedAt).toEqual(T1);
    expect(version.validatedAt).toEqual(T0);
    expect(version.createdAt).toEqual(T0);
    expect(version.version).toBe(1);
  });
});
