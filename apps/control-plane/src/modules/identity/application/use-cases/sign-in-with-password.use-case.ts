import { ErrorCodes, type DomainError } from "@vetoflux/errors";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import type { User } from "../../domain/entities/user.entity.ts";
import type { LockoutPolicy } from "../../domain/services/lockout-policy.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { PasswordHasher } from "../ports/services/password-hasher.port.ts";
import type {
  IssuedSession,
  IssueSession,
} from "../ports/use-cases/issue-session.use-case.port.ts";
import type {
  SignInWithPassword,
  SignInWithPasswordInput,
  SignInWithPasswordResult,
} from "../ports/use-cases/sign-in-with-password.use-case.port.ts";

type RefusalCode = typeof ErrorCodes.INVALID_CREDENTIALS | typeof ErrorCodes.ACCOUNT_LOCKED;

type Outcome =
  | { kind: "signed_in"; user: User; session: IssuedSession }
  | { kind: "refused"; code: RefusalCode };

const INVALID_CREDENTIALS = { kind: "refused", code: ErrorCodes.INVALID_CREDENTIALS } as const;

function refusal(code: RefusalCode): DomainError {
  return code === ErrorCodes.ACCOUNT_LOCKED
    ? IdentityErrors.accountLocked()
    : IdentityErrors.invalidCredentials();
}

export class SignInWithPasswordUseCase implements SignInWithPassword {
  readonly #lookup: IdentityLookupRepository;
  readonly #transaction: IdentityTransaction;
  readonly #passwords: PasswordHasher;
  readonly #clock: Clock;
  readonly #lockout: LockoutPolicy;
  readonly #issueSession: IssueSession;

  constructor(deps: {
    lookup: IdentityLookupRepository;
    transaction: IdentityTransaction;
    passwords: PasswordHasher;
    clock: Clock;
    lockout: LockoutPolicy;
    issueSession: IssueSession;
  }) {
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#passwords = deps.passwords;
    this.#clock = deps.clock;
    this.#lockout = deps.lockout;
    this.#issueSession = deps.issueSession;
  }

  async execute(input: SignInWithPasswordInput): Promise<SignInWithPasswordResult> {
    const email = EmailAddress.create(input.email);
    // Security: validated first, so an oversized password never reaches Argon2.
    const password = PlainPassword.create(input.password);

    const userId = await this.#lookup.findUserIdByEmail(email);
    if (userId === null) {
      // Security: same Argon2 cost as a real account, so timing does not reveal which emails exist.
      await this.#passwords.verifyDummy(password);
      throw refusal(ErrorCodes.INVALID_CREDENTIALS);
    }

    // Returned, not thrown: a counted failure must commit (docs/specs/s4-sign-in.md §4).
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
    input: SignInWithPasswordInput,
    repositories: IdentityRepositories,
  ): Promise<Outcome> {
    const now = this.#clock.now();
    const user = await repositories.users.findById(userId);
    if (user === null) {
      await this.#passwords.verifyDummy(password);
      return INVALID_CREDENTIALS;
    }
    if (user.isLocked(now)) {
      // Security: lock checked first; no real hash is checked while locked (spec §12 Q11).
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
