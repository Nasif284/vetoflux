import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IActivePolicyRepository } from "../repositories/active-policy.repository.port.ts";
import type { IConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { IConfigPublicationRepository } from "../repositories/config-publication.repository.port.ts";
import type { IPolicyRuleRepository } from "../repositories/policy-rule.repository.port.ts";
import type { IPolicyVersionRepository } from "../repositories/policy-version.repository.port.ts";
import type { IRuleTemplateRepository } from "../repositories/rule-template.repository.port.ts";

export interface IPolicyRepositories {
  versions: IPolicyVersionRepository;
  rules: IPolicyRuleRepository;
  activePolicies: IActivePolicyRepository;
  templates: IRuleTemplateRepository;
  configPublications: IConfigPublicationRepository;
  configChanges: IConfigChangeOutboxRepository;
}

export interface IPoliciesTransaction {
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IPolicyRepositories) => Promise<T>,
  ): Promise<T>;
}
