import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type {
  GetUserProfile,
  GetUserProfileInput,
  GetUserProfileResult,
} from "../ports/use-cases/get-user-profile.use-case.port.ts";

export class GetUserProfileUseCase implements GetUserProfile {
  readonly #transaction: IdentityTransaction;

  constructor(deps: { transaction: IdentityTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: GetUserProfileInput): Promise<GetUserProfileResult | null> {
    const userId = UserId.create(input.userId);
    // Security: read as that user, so RLS lets this see only the user's own row.
    const user = await this.#transaction.asUser(userId, (repositories) =>
      repositories.users.findById(userId),
    );
    if (user === null) {
      return null;
    }
    return { userId: user.id.value, email: user.email.value, displayName: user.displayName.value };
  }
}
