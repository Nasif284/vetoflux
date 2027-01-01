import type { PolicyVersion } from "../../domain/entities/policy-version.entity.ts";
import type { PolicyVersionSummary } from "../ports/use-cases/list-policy-versions.use-case.port.ts";

export function toPolicyVersionSummary(version: PolicyVersion): PolicyVersionSummary {
  return {
    id: version.id.value,
    versionNo: version.versionNo.value,
    status: version.status,
    version: version.version,
    basedOnVersionNo: version.basedOn?.versionNo.value ?? null,
    changeNote: version.changeNote?.value ?? null,
    validatedAt: version.validatedAt,
    publishedAt: version.publishedAt,
    publishedBy: version.publishedBy?.value ?? null,
    createdAt: version.createdAt,
    updatedAt: version.updatedAt,
  };
}
