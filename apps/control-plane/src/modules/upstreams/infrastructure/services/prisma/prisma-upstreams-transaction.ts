import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { withWorkspace } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IUpstreamRepositories,
  IUpstreamsTransaction,
} from "../../../application/ports/services/upstreams-transaction.port.ts";
import { PrismaConfigChangeOutboxRepository } from "../../repositories/prisma-config-change-outbox.repository.ts";
import { PrismaConfigPublicationRepository } from "../../repositories/prisma-config-publication.repository.ts";
import { PrismaToolChangeOutboxRepository } from "../../repositories/prisma-tool-change-outbox.repository.ts";
import { PrismaToolRepository } from "../../repositories/prisma-tool.repository.ts";
import { PrismaUpstreamCredentialRepository } from "../../repositories/prisma-upstream-credential.repository.ts";
import { PrismaUpstreamGrantRepository } from "../../repositories/prisma-upstream-grant.repository.ts";
import { PrismaUpstreamRepository } from "../../repositories/prisma-upstream.repository.ts";

// Archiving an upstream with 1000 tools may pass Prisma's default of 5 seconds on a busy database.
const TRANSACTION_TIMEOUT_MS = 10_000;

export interface IUpstreamsTransactionSettings {
  newId: () => string;
}

export class PrismaUpstreamsTransaction implements IUpstreamsTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: IUpstreamsTransactionSettings;

  constructor(prisma: PrismaClient, settings: IUpstreamsTransactionSettings) {
    this.#prisma = prisma;
    this.#settings = settings;
  }

  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IUpstreamRepositories) => Promise<T>,
  ): Promise<T> {
    const context = { workspaceId: scope.workspaceId.value, userId: scope.userId.value };
    const newId = this.#settings.newId;
    return withWorkspace(
      this.#prisma,
      context,
      (tx) =>
        work({
          upstreams: new PrismaUpstreamRepository(tx),
          credentials: new PrismaUpstreamCredentialRepository(tx, { newId }),
          grants: new PrismaUpstreamGrantRepository(tx),
          configPublications: new PrismaConfigPublicationRepository(tx),
          configChanges: new PrismaConfigChangeOutboxRepository(tx, { newId }),
          tools: new PrismaToolRepository(tx),
          toolChanges: new PrismaToolChangeOutboxRepository(tx, { newId }),
        }),
      { timeoutMs: TRANSACTION_TIMEOUT_MS },
    );
  }
}
