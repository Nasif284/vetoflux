import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { withWorkspace } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IToolsTransaction,
  IToolsTransactionRepositories,
} from "../../../application/ports/services/tools-transaction.port.ts";
import { PrismaConfigChangeOutboxRepository } from "../../repositories/prisma-config-change-outbox.repository.ts";
import { PrismaConfigPublicationRepository } from "../../repositories/prisma-config-publication.repository.ts";
import { PrismaSealedCredentialRepository } from "../../repositories/prisma-sealed-credential.repository.ts";
import { PrismaToolChangeOutboxRepository } from "../../repositories/prisma-tool-change-outbox.repository.ts";
import { PrismaToolFingerprintRepository } from "../../repositories/prisma-tool-fingerprint.repository.ts";
import { PrismaToolRepository } from "../../repositories/prisma-tool.repository.ts";
import { PrismaUpstreamCredentialRepository } from "../../repositories/prisma-upstream-credential.repository.ts";
import { PrismaUpstreamRepository } from "../../repositories/prisma-upstream.repository.ts";

// Saving a sync of 1000 tools may pass Prisma's default of 5 seconds on a busy database.
const TRANSACTION_TIMEOUT_MS = 10_000;

export interface IToolsTransactionSettings {
  newId: () => string;
}

export class PrismaToolsTransaction implements IToolsTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: IToolsTransactionSettings;

  constructor(prisma: PrismaClient, settings: IToolsTransactionSettings) {
    this.#prisma = prisma;
    this.#settings = settings;
  }

  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IToolsTransactionRepositories) => Promise<T>,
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
          sealedCredentials: new PrismaSealedCredentialRepository(tx),
          tools: new PrismaToolRepository(tx),
          fingerprints: new PrismaToolFingerprintRepository(tx),
          configPublications: new PrismaConfigPublicationRepository(tx),
          configChanges: new PrismaConfigChangeOutboxRepository(tx, { newId }),
          toolChanges: new PrismaToolChangeOutboxRepository(tx, { newId }),
        }),
      { timeoutMs: TRANSACTION_TIMEOUT_MS },
    );
  }
}
