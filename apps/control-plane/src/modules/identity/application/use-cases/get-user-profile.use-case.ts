import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type {
  GetUserProfile,
  GetUserProfileInput,
  GetUserProfileResult,
} from "../ports/use-cases/get-user-profile.use-case.port.ts";
import { toUserProfile } from "../mappers/user-profile.mapper.ts";

export class GetUserProfileUseCase implements GetUserProfile {
  readonly #transaction: IdentityTransaction;

  constructor(deps: { transaction: IdentityTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: GetUserProfileInput): Promise<GetUserProfileResult | null> {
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
