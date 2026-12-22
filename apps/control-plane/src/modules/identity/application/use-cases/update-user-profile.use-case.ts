import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import type { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type {
  UpdateUserProfile,
  UpdateUserProfileInput,
  UpdateUserProfileResult,
} from "../ports/use-cases/update-user-profile.use-case.port.ts";

export class UpdateUserProfileUseCase implements UpdateUserProfile {
  readonly #transaction: IdentityTransaction;

  constructor(deps: { transaction: IdentityTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: UpdateUserProfileInput): Promise<UpdateUserProfileResult> {
    const displayName = DisplayName.create(input.displayName);
    const userId = UserId.create(input.userId);

    const saved = await this.#transaction.asUser(userId, async (repositories) => {
      const user = await repositories.users.findById(userId);
      if (user === null) {
        throw IdentityErrors.signInAgain();
      }
      if (user.version !== input.version) {
        throw IdentityErrors.userChanged();
      }
      if (!user.changeDisplayName(displayName)) {
        return user;
      }
      // The save runs WHERE version matches, so a change made meanwhile still answers 409.
      await repositories.users.save(user);
      return repositories.users.findById(userId);
    });
    if (saved === null) {
      throw IdentityErrors.signInAgain();
    }
    return resultOf(saved);
  }
}

function resultOf(user: User): UpdateUserProfileResult {
  return {
    userId: user.id.value,
    email: user.email.value,
    displayName: user.displayName.value,
    version: user.version,
  };
}
