import { ActionToken } from "../../domain/action-token.ts";
import { DisplayName } from "../../domain/display-name.ts";
import { Email } from "../../domain/email.ts";
import { PlainPassword } from "../../domain/plain-password.ts";
import { User } from "../../domain/user.ts";
import type { Clock } from "../ports/clock.ts";
import type { IdGenerator } from "../ports/id-generator.ts";
import type { IdentityUnitOfWork } from "../ports/identity-unit-of-work.ts";
import type { PasswordHasher } from "../ports/password-hasher.ts";
import type { SecureTokenFactory } from "../ports/secure-token-factory.ts";
import type { ClientInfo, SessionTokens, StartSession } from "./start-session.ts";

export interface SignUpInput {
  email: string;
  password: string;
  displayName: string;
  client: ClientInfo;
}

/**
 * Creates an account with email and password, queues the verification email, and signs the
 * new user in (spec Q10). A taken email fails with VF_CONFLICT (api.md: 409).
 */
export class SignUp {
  readonly #db: IdentityUnitOfWork;
  readonly #hasher: PasswordHasher;
  readonly #tokens: SecureTokenFactory;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #startSession: StartSession;
  readonly #dashboardOrigin: string;

  constructor(deps: {
    db: IdentityUnitOfWork;
    hasher: PasswordHasher;
    tokens: SecureTokenFactory;
    ids: IdGenerator;
    clock: Clock;
    startSession: StartSession;
    /** Where the verification link points, e.g. https://app.vetoflux.com. */
    dashboardOrigin: string;
  }) {
    this.#db = deps.db;
    this.#hasher = deps.hasher;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#startSession = deps.startSession;
    this.#dashboardOrigin = deps.dashboardOrigin;
  }

  async execute(input: SignUpInput): Promise<{ user: User; session: SessionTokens }> {
    // Validate everything before any work: bad input stores nothing.
    const email = Email.create(input.email);
    const password = PlainPassword.create(input.password);
    const displayName = DisplayName.create(input.displayName);

    // Hashed before the transaction opens, so the slow Argon2id work holds no database row.
    const passwordHash = await this.#hasher.hash(password);
    const now = this.#clock.now();

    // One unit of work: the user, the verification token, its email and the first session are
    // all kept, or (taken email, outbox failure) none of them is.
    return this.#db.run(null, async (stores) => {
      const user = User.register({
        id: this.#ids.next(),
        email,
        displayName,
        passwordHash,
        // Random and secret: changing it later ends every session of this user.
        securityStamp: this.#tokens.create().token,
        now,
      });
      await stores.users.insert(user);

      const verify = this.#tokens.create();
      await stores.actionTokens.insert(
        ActionToken.issue({
          id: this.#ids.next(),
          userId: user.id,
          purpose: "email_verify",
          // Only the hash is stored; the token itself exists only in the emailed link.
          tokenHash: verify.hash,
          now,
        }),
      );
      await stores.outbox.enqueue({
        template: "email_verify",
        toEmail: email,
        payload: { verificationUrl: this.#verificationUrl(verify.token) },
      });

      const session = await this.#startSession.start(stores.refreshTokens, {
        userId: user.id,
        now,
        client: input.client,
      });
      return { user, session };
    });
  }

  /** `{DASHBOARD_ORIGIN}/verify-email?token=…` (spec Q12). URL encodes the token safely. */
  #verificationUrl(token: string): string {
    const url = new URL("/verify-email", this.#dashboardOrigin);
    url.searchParams.set("token", token);
    return url.toString();
  }
}
