import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IIdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type {
  IUpdateUserProfile,
  IUpdateUserProfileInput,
  IUpdateUserProfileResult,
} from "../ports/use-cases/update-user-profile.use-case.port.ts";
import { toUserProfile } from "../mappers/user-profile.mapper.ts";

export class UpdateUserProfileUseCase implements IUpdateUserProfile {
  readonly #transaction: IIdentityTransaction;

  constructor(deps: { transaction: IIdentityTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: IUpdateUserProfileInput): Promise<IUpdateUserProfileResult> {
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
      await repositories.users.save(user);
      return repositories.users.findById(userId);
    });
    if (saved === null) {
      throw IdentityErrors.signInAgain();
    }
    return toUserProfile(saved);
  }
}
