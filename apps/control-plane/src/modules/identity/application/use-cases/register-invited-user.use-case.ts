import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";
import type { IIdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type { IIdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { IPasswordHasher } from "../ports/services/password-hasher.port.ts";
import type { IIssueSession } from "../ports/use-cases/issue-session.use-case.port.ts";
import type {
  IRegisterInvitedUser,
  IRegisterInvitedUserInput,
  IRegisterInvitedUserResult,
} from "../ports/use-cases/register-invited-user.use-case.port.ts";
import { toRegisteredInvitedUser } from "../mappers/registered-invited-user.mapper.ts";

export class RegisterInvitedUserUseCase implements IRegisterInvitedUser {
  readonly #transaction: IIdentityTransaction;
  readonly #lookup: IIdentityLookupRepository;
  readonly #passwords: IPasswordHasher;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;
  readonly #issueSession: IIssueSession;

  constructor(deps: {
    transaction: IIdentityTransaction;
    lookup: IIdentityLookupRepository;
    passwords: IPasswordHasher;
    ids: IIdGenerator;
    clock: IClock;
    issueSession: IIssueSession;
  }) {
    this.#transaction = deps.transaction;
    this.#lookup = deps.lookup;
    this.#passwords = deps.passwords;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#issueSession = deps.issueSession;
  }

  async execute<T>(input: IRegisterInvitedUserInput<T>): Promise<IRegisterInvitedUserResult<T>> {
    const email = EmailAddress.create(input.email);
    const password = PlainPassword.create(input.password);
    const displayName = DisplayName.create(input.displayName);

    // Security: an existing account is refused before Argon2, so a repeat costs no hashing.
    if ((await this.#lookup.findUserIdByEmail(email)) !== null) {
      throw IdentityErrors.accountExists();
    }

    // Security: hashed outside any transaction, so a slow Argon2 run holds no row lock.
    const passwordHash = await this.#passwords.hash(password);
    const userId = UserId.create(this.#ids.newId());

    return this.#transaction.asNewInvitedUser(userId, async (repositories) => {
      if ((await repositories.lookups.findUserIdByEmail(email)) !== null) {
        throw IdentityErrors.accountExists();
      }
      const user = User.registerWithPassword({
        id: userId,
        email,
        displayName,
        passwordHash,
        securityStamp: this.#ids.newId(),
        now: this.#clock.now(),
      });
      await repositories.users.add(user);

      // Security: in the same transaction, so the account commits only with its membership.
      const joined = await input.joinWorkspace(userId);

      const session = await this.#issueSession.execute({
        userId,
        ip: input.ip,
        userAgent: input.userAgent,
        repositories,
      });
      return {
        user: toRegisteredInvitedUser(user),
        session,
        joined,
      };
    });
  }
}
