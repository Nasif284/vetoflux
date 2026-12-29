import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IIdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type {
  IGetUserProfile,
  IGetUserProfileInput,
  IGetUserProfileResult,
} from "../ports/use-cases/get-user-profile.use-case.port.ts";
import { toUserProfile } from "../mappers/user-profile.mapper.ts";

export class GetUserProfileUseCase implements IGetUserProfile {
  readonly #transaction: IIdentityTransaction;

  constructor(deps: { transaction: IIdentityTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: IGetUserProfileInput): Promise<IGetUserProfileResult | null> {
    const userId = UserId.create(input.userId);
    const user = await this.#transaction.asUser(userId, (repositories) =>
      repositories.users.findById(userId),
    );
    if (user === null) {
      return null;
    }
    return toUserProfile(user);
  }
}
