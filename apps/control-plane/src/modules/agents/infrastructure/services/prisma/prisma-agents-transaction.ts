import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { withWorkspace } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IAgentRepositories,
  IAgentsTransaction,
} from "../../../application/ports/services/agents-transaction.port.ts";
import { PrismaAgentGrantRepository } from "../../repositories/prisma-agent-grant.repository.ts";
import { PrismaAgentKeyRepository } from "../../repositories/prisma-agent-key.repository.ts";
import { PrismaAgentRepository } from "../../repositories/prisma-agent.repository.ts";
import { PrismaConfigChangeOutboxRepository } from "../../repositories/prisma-config-change-outbox.repository.ts";
import { PrismaConfigPublicationRepository } from "../../repositories/prisma-config-publication.repository.ts";
import { PrismaGrantableToolRepository } from "../../repositories/prisma-grantable-tool.repository.ts";
import { PrismaGrantableUpstreamRepository } from "../../repositories/prisma-grantable-upstream.repository.ts";

export interface IAgentsTransactionSettings {
  newId: () => string;
}

export class PrismaAgentsTransaction implements IAgentsTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: IAgentsTransactionSettings;

  constructor(prisma: PrismaClient, settings: IAgentsTransactionSettings) {
    this.#prisma = prisma;
    this.#settings = settings;
  }

  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IAgentRepositories) => Promise<T>,
  ): Promise<T> {
    const context = { workspaceId: scope.workspaceId.value, userId: scope.userId.value };
    return withWorkspace(this.#prisma, context, (tx) =>
      work({
        agents: new PrismaAgentRepository(tx),
        keys: new PrismaAgentKeyRepository(tx),
        grants: new PrismaAgentGrantRepository(tx),
        upstreams: new PrismaGrantableUpstreamRepository(tx),
        tools: new PrismaGrantableToolRepository(tx),
        configPublications: new PrismaConfigPublicationRepository(tx),
        configChanges: new PrismaConfigChangeOutboxRepository(tx, { newId: this.#settings.newId }),
      }),
    );
  }
}
