import { DomainError } from "@vetoflux/errors";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type { ExternalLoginRepository } from "../../../application/ports/repositories/external-login.repository.port.ts";
import type { ExternalLogin } from "../../../domain/entities/external-login.entity.ts";
import { isUniqueViolationOf } from "../../../../../shared/infrastructure/prisma/prisma-unique-violation.ts";

// Either one means "this login cannot be added": the provider account is linked to someone, or
// this user already has a login with the provider.
const CONFLICT_INDEXES = [
  "uq_user_external_logins__provider__provider_user_id",
  "uq_user_external_logins__user_id__provider",
];

/** Works inside one RLS transaction: it can add logins only for the user in `app.user_id`. */
export class PrismaExternalLoginRepository implements ExternalLoginRepository {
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
        throw new DomainError("VF_CONFLICT", "This sign-in method is already linked.");
      }
      throw error;
    }
  }
}
