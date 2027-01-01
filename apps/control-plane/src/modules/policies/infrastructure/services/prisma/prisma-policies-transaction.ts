import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { withWorkspace } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IPoliciesTransaction,
  IPolicyRepositories,
} from "../../../application/ports/services/policies-transaction.port.ts";
import { PrismaActivePolicyRepository } from "../../repositories/prisma-active-policy.repository.ts";
import { PrismaConfigChangeOutboxRepository } from "../../repositories/prisma-config-change-outbox.repository.ts";
import { PrismaConfigPublicationRepository } from "../../repositories/prisma-config-publication.repository.ts";
import { PrismaPolicyRuleRepository } from "../../repositories/prisma-policy-rule.repository.ts";
import { PrismaPolicyVersionRepository } from "../../repositories/prisma-policy-version.repository.ts";
import { PrismaRuleTemplateRepository } from "../../repositories/prisma-rule-template.repository.ts";

export interface IPoliciesTransactionSettings {
  newId: () => string;
}

export class PrismaPoliciesTransaction implements IPoliciesTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: IPoliciesTransactionSettings;

  constructor(prisma: PrismaClient, settings: IPoliciesTransactionSettings) {
    this.#prisma = prisma;
    this.#settings = settings;
  }

  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IPolicyRepositories) => Promise<T>,
  ): Promise<T> {
    const context = { workspaceId: scope.workspaceId.value, userId: scope.userId.value };
    return withWorkspace(this.#prisma, context, (tx) =>
      work({
        versions: new PrismaPolicyVersionRepository(tx),
        rules: new PrismaPolicyRuleRepository(tx),
        activePolicies: new PrismaActivePolicyRepository(tx),
        templates: new PrismaRuleTemplateRepository(tx),
        configPublications: new PrismaConfigPublicationRepository(tx),
        configChanges: new PrismaConfigChangeOutboxRepository(tx, { newId: this.#settings.newId }),
      }),
    );
  }
}
