import type { Prisma } from "../../../../../generated/prisma/client.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { PolicyVersion } from "../../../domain/entities/policy-version.entity.ts";
import { POLICY_STATUS_VALUES } from "../../../domain/enums/policy-status.enum.ts";
import { ChangeNote } from "../../../domain/value-objects/change-note.value-object.ts";
import { PolicyVersionId } from "../../../domain/value-objects/policy-version-id.value-object.ts";
import { PolicyVersionNo } from "../../../domain/value-objects/policy-version-no.value-object.ts";
import { oneOf } from "./stored-value.ts";

// Without the compiled bundle: up to 256 KiB that no reader of a version needs.
export const POLICY_VERSION_COLUMNS = {
  id: true,
  workspaceId: true,
  versionNo: true,
  status: true,
  basedOn: { select: { id: true, versionNo: true } },
  changeNote: true,
  validatedAt: true,
  publishedBy: true,
  publishedAt: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  version: true,
} as const satisfies Prisma.PolicyVersionSelect;

export type PolicyVersionRow = Prisma.PolicyVersionGetPayload<{
  select: typeof POLICY_VERSION_COLUMNS;
}>;

export const PolicyVersionMapper = {
  toDomain(row: PolicyVersionRow): PolicyVersion {
    try {
      return PolicyVersion.restore({
        id: PolicyVersionId.create(row.id),
        workspaceId: WorkspaceId.create(row.workspaceId),
        versionNo: PolicyVersionNo.create(row.versionNo),
        status: oneOf(POLICY_STATUS_VALUES, row.status, "status"),
        basedOn:
          row.basedOn === null
            ? null
            : {
                id: PolicyVersionId.create(row.basedOn.id),
                versionNo: PolicyVersionNo.create(row.basedOn.versionNo),
              },
        changeNote: row.changeNote === null ? null : ChangeNote.create(row.changeNote),
        validatedAt: row.validatedAt,
        publishedBy: row.publishedBy === null ? null : UserId.create(row.publishedBy),
        publishedAt: row.publishedAt,
        createdBy: row.createdBy === null ? null : UserId.create(row.createdBy),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        version: row.version,
      });
    } catch (error) {
      throw new Error("A stored policy version row is not valid.", {
        cause: error,
      });
    }
  },
};
