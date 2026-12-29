import { ErrorCodes, type DomainError } from "@vetoflux/errors";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import type { User } from "../../domain/entities/user.entity.ts";
import type { LockoutPolicy } from "../../domain/services/lockout-policy.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IIdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type {
  IIdentityRepositories,
  IIdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { IPasswordHasher } from "../ports/services/password-hasher.port.ts";
import type {
  IIssuedSession,
  IIssueSession,
} from "../ports/use-cases/issue-session.use-case.port.ts";
import type {
  ISignInWithPassword,
  ISignInWithPasswordInput,
  ISignInWithPasswordResult,
} from "../ports/use-cases/sign-in-with-password.use-case.port.ts";

type RefusalCode = typeof ErrorCodes.INVALID_CREDENTIALS | typeof ErrorCodes.ACCOUNT_LOCKED;

type Outcome =
  | { kind: "signed_in"; user: User; session: IIssuedSession }
  | { kind: "refused"; code: RefusalCode };

const INVALID_CREDENTIALS = { kind: "refused", code: ErrorCodes.INVALID_CREDENTIALS } as const;

function refusal(code: RefusalCode): DomainError {
  return code === ErrorCodes.ACCOUNT_LOCKED
    ? IdentityErrors.accountLocked()
    : IdentityErrors.invalidCredentials();
}

export class SignInWithPasswordUseCase implements ISignInWithPassword {
  readonly #lookup: IIdentityLookupRepository;
  readonly #transaction: IIdentityTransaction;
  readonly #passwords: IPasswordHasher;
  readonly #clock: IClock;
  readonly #lockout: LockoutPolicy;
  readonly #issueSession: IIssueSession;

  constructor(deps: {
    lookup: IIdentityLookupRepository;
    transaction: IIdentityTransaction;
    passwords: IPasswordHasher;
    clock: IClock;
    lockout: LockoutPolicy;
    issueSession: IIssueSession;
  }) {
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#passwords = deps.passwords;
    this.#clock = deps.clock;
    this.#lockout = deps.lockout;
    this.#issueSession = deps.issueSession;
  }

  async execute(input: ISignInWithPasswordInput): Promise<ISignInWithPasswordResult> {
    const email = EmailAddress.create(input.email);
    const password = PlainPassword.create(input.password);

    const userId = await this.#lookup.findUserIdByEmail(email);
    if (userId === null) {
      // Security: same Argon2 cost as a real account, so timing does not reveal which emails exist.
      await this.#passwords.verifyDummy(password);
      throw refusal(ErrorCodes.INVALID_CREDENTIALS);
    }

    // Security: returned, not thrown, so the failure count commits. See docs/specs/completed/s4-sign-in.md §4
    const outcome = await this.#transaction.asUser(userId, (repositories) =>
      this.#attempt(userId, password, input, repositories),
    );
    if (outcome.kind === "refused") {
      throw refusal(outcome.code);
    }
    return { userId, user: outcome.user, session: outcome.session };
  }

  async #attempt(
    userId: UserId,
    password: PlainPassword,
    input: ISignInWithPasswordInput,
    repositories: IIdentityRepositories,
  ): Promise<Outcome> {
    const now = this.#clock.now();
    const user = await repositories.users.findById(userId);
    if (user === null) {
      await this.#passwords.verifyDummy(password);
      return INVALID_CREDENTIALS;
    }
    if (user.isLocked(now)) {
      await this.#passwords.verifyDummy(password);
      return { kind: "refused", code: ErrorCodes.ACCOUNT_LOCKED };
    }
    if (user.passwordHash === null) {
      await this.#passwords.verifyDummy(password);
      return INVALID_CREDENTIALS;
    }

    const check = await this.#passwords.verify(user.passwordHash, password);
    if (!check.valid) {
      user.recordFailedLogin(now, this.#lockout);
      await repositories.users.save(user);
      return INVALID_CREDENTIALS;
    }

    user.recordSuccessfulLogin(now);
    if (check.needsRehash) {
      user.upgradePasswordHash(await this.#passwords.hash(password));
    }
    await repositories.users.save(user);
    const session = await this.#issueSession.execute({
      userId,
      ip: input.ip,
      userAgent: input.userAgent,
      repositories,
    });
    return { kind: "signed_in", user, session };
  }
}
