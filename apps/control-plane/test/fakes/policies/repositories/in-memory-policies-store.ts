import type { IConfigChange } from "../../../../src/modules/policies/application/ports/repositories/config-change-outbox.repository.port.ts";
import type { IRuleTemplate } from "../../../../src/modules/policies/application/ports/repositories/rule-template.repository.port.ts";
import type { IPolicyRuleInput } from "../../../../src/modules/policies/application/ports/use-cases/update-draft.use-case.port.ts";
import { PolicyRule } from "../../../../src/modules/policies/domain/entities/policy-rule.entity.ts";
import { PolicyVersion } from "../../../../src/modules/policies/domain/entities/policy-version.entity.ts";
import {
  PolicyStatuses,
  type PolicyStatus,
} from "../../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { ChangeNote } from "../../../../src/modules/policies/domain/value-objects/change-note.value-object.ts";
import type { CompiledPolicy } from "../../../../src/modules/policies/domain/value-objects/compiled-policy.value-object.ts";
import { PolicyVersionId } from "../../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import { PolicyVersionNo } from "../../../../src/modules/policies/domain/value-objects/policy-version-no.value-object.ts";
import type { ConfigPublicationReason } from "../../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";

export interface IStoredRuleTemplate extends IRuleTemplate {
  isActive: boolean;
}

export interface ISeedVersion {
  workspaceId: WorkspaceId;
  versionNo: number;
  status: PolicyStatus;
  createdBy: UserId;
  at: Date;
  rules?: readonly IPolicyRuleInput[];
}

export interface IRequestedPublication {
  reason: ConfigPublicationReason;
  configVersion: bigint;
}

export interface IPoliciesStoreSnapshot {
  versions: Map<string, PolicyVersion>;
  rules: Map<string, PolicyRule[]>;
  activeVersions: Map<string, string>;
  configChanges: IConfigChange[];
  bundles: Map<string, CompiledPolicy>;
  configVersion: bigint;
  publications: IRequestedPublication[];
}

export function copyVersion(
  version: PolicyVersion,
  overrides: { validatedAt?: Date; updatedAt?: Date; status?: PolicyStatus } = {},
): PolicyVersion {
  return PolicyVersion.restore({
    id: version.id,
    workspaceId: version.workspaceId,
    versionNo: version.versionNo,
    status: overrides.status ?? version.status,
    basedOn: version.basedOn,
    changeNote: version.changeNote,
    validatedAt: overrides.validatedAt ?? version.validatedAt,
    publishedBy: version.publishedBy,
    publishedAt: version.publishedAt,
    createdBy: version.createdBy,
    createdAt: version.createdAt,
    updatedAt: overrides.updatedAt ?? version.updatedAt,
    version: version.version,
  });
}

export class InMemoryPoliciesStore {
  versions = new Map<string, PolicyVersion>();
  rules = new Map<string, PolicyRule[]>();
  activeVersions = new Map<string, string>();
  configChanges: IConfigChange[] = [];
  templates: IStoredRuleTemplate[] = [];
  /** Compiled bundles by version id. */
  bundles = new Map<string, CompiledPolicy>();
  configVersion = 0n;
  publications: IRequestedPublication[] = [];
  /** Repository calls in order; a rollback does not remove them. */
  readonly calls: string[] = [];
  #seeded = 0;

  versionsOf(workspaceId: WorkspaceId): PolicyVersion[] {
    return [...this.versions.values()].filter((stored) => stored.workspaceId.equals(workspaceId));
  }

  draftOf(workspaceId: WorkspaceId): PolicyVersion | undefined {
    return this.versionsOf(workspaceId).find((stored) => stored.status === PolicyStatuses.DRAFT);
  }

  rulesOf(versionId: string): PolicyRule[] {
    return this.rules.get(versionId) ?? [];
  }

  /** Puts a version in place as earlier publishes would have; a published one becomes active. */
  seedVersion(seed: ISeedVersion): PolicyVersion {
    const id = PolicyVersionId.create(this.#nextId());
    const frozen =
      seed.status === PolicyStatuses.PUBLISHED || seed.status === PolicyStatuses.SUPERSEDED;
    const version = PolicyVersion.restore({
      id,
      workspaceId: seed.workspaceId,
      versionNo: PolicyVersionNo.create(seed.versionNo),
      status: seed.status,
      basedOn: null,
      changeNote: frozen ? ChangeNote.create("seeded") : null,
      validatedAt: frozen ? seed.at : null,
      publishedBy: frozen ? seed.createdBy : null,
      publishedAt: frozen ? seed.at : null,
      createdBy: seed.createdBy,
      createdAt: seed.at,
      updatedAt: seed.at,
      version: 1,
    });
    this.versions.set(id.value, version);
    this.rules.set(
      id.value,
      (seed.rules ?? []).map((rule) => PolicyRule.create({ id: this.#nextId(), ...rule })),
    );
    if (seed.status === PolicyStatuses.PUBLISHED) {
      this.activeVersions.set(seed.workspaceId.value, id.value);
    }
    return copyVersion(version);
  }

  markValidated(workspaceId: WorkspaceId, at: Date): void {
    const draft = this.draftOf(workspaceId);
    if (draft === undefined) {
      throw new Error("No draft to mark as validated");
    }
    this.versions.set(draft.id.value, copyVersion(draft, { validatedAt: at }));
  }

  snapshot(): IPoliciesStoreSnapshot {
    return {
      versions: new Map(this.versions),
      rules: new Map(this.rules),
      activeVersions: new Map(this.activeVersions),
      configChanges: [...this.configChanges],
      bundles: new Map(this.bundles),
      configVersion: this.configVersion,
      publications: [...this.publications],
    };
  }

  restore(snapshot: IPoliciesStoreSnapshot): void {
    this.versions = new Map(snapshot.versions);
    this.rules = new Map(snapshot.rules);
    this.activeVersions = new Map(snapshot.activeVersions);
    this.configChanges = [...snapshot.configChanges];
    this.bundles = new Map(snapshot.bundles);
    this.configVersion = snapshot.configVersion;
    this.publications = [...snapshot.publications];
  }

  #nextId(): string {
    this.#seeded += 1;
    return `0193a5e0-1111-7000-8000-${this.#seeded.toString(16).padStart(12, "0")}`;
  }
}
