import type { ConfigPublicationReason } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { requestConfigPublication } from "../../../../shared/infrastructure/prisma/config-publication-requester.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { IConfigPublicationRepository } from "../../application/ports/repositories/config-publication.repository.port.ts";

export class PrismaConfigPublicationRepository implements IConfigPublicationRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  request(reason: ConfigPublicationReason): Promise<bigint> {
    return requestConfigPublication(this.#tx, reason);
  }
}
