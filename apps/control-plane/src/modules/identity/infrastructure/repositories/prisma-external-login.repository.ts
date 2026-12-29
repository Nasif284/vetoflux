import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { IExternalLoginRepository } from "../../application/ports/repositories/external-login.repository.port.ts";
import type { ExternalLogin } from "../../domain/entities/external-login.entity.ts";
import { isUniqueViolationOf } from "../../../../shared/infrastructure/prisma/prisma-unique-violation.ts";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";

const CONFLICT_INDEXES = [
  "uq_user_external_logins__provider__provider_user_id",
  "uq_user_external_logins__user_id__provider",
];

export class PrismaExternalLoginRepository implements IExternalLoginRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async add(login: ExternalLogin): Promise<void> {
    try {
      await this.#tx.userExternalLogin.create({
        data: {
          id: login.id,
          userId: login.userId.value,
          provider: login.provider,
          providerUserId: login.providerUserId,
          createdAt: login.createdAt,
        },
      });
    } catch (error) {
      if (CONFLICT_INDEXES.some((index) => isUniqueViolationOf(error, index))) {
        // Security: no `cause`, because the driver's error text can hold the Google subject.
        throw IdentityErrors.externalLoginLinked();
      }
      throw error;
    }
  }
}
