import { SignupRequest } from "../../domain/entities/signup-request.entity.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type { IIdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { IOpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type {
  IStartSignUp,
  IStartSignUpInput,
} from "../ports/use-cases/start-sign-up.use-case.port.ts";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";

export interface IStartSignUpSettings {
  dashboardOrigin: string;
  signupCompletePath: string;
  loginPath: string;
}

const MAX_STARTS_PER_WINDOW = 3;
const WINDOW_MILLISECONDS = 60 * 60 * 1000;

export class StartSignUpUseCase implements IStartSignUp {
  readonly #transaction: IIdentityTransaction;
  readonly #tokens: IOpaqueTokenFactory;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;
  readonly #settings: IStartSignUpSettings;

  constructor(deps: {
    transaction: IIdentityTransaction;
    tokens: IOpaqueTokenFactory;
    ids: IIdGenerator;
    clock: IClock;
    settings: IStartSignUpSettings;
  }) {
    this.#transaction = deps.transaction;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#settings = deps.settings;
  }

  async execute(input: IStartSignUpInput): Promise<void> {
    const email = EmailAddress.create(input.email);

    await this.#transaction.asSignup(async (repositories) => {
      const now = this.#clock.now();
      const windowStart = new Date(now.getTime() - WINDOW_MILLISECONDS);
      const recent = await repositories.signupRequests.countCreatedSince(email, windowStart);
      if (recent >= MAX_STARTS_PER_WINDOW) {
        throw IdentityErrors.signUpRateLimited();
      }

      const existingUserId = await repositories.lookups.findUserIdByEmail(email);

      // Security: both branches make the same calls, so the answer never reveals an account.
      const token = this.#tokens.create();
      const request = SignupRequest.issue({
        id: this.#ids.newId(),
        email,
        tokenHash: token.hash,
        requestedIp: input.ip,
        now,
      });
      await repositories.signupRequests.add(request);

      if (existingUserId !== null) {
        await repositories.emailOutbox.enqueueExistingAccountEmail({
          toEmail: email,
          loginUrl: this.#loginUrl(),
          linkExpiresAt: request.expiresAt,
        });
      } else {
        await repositories.emailOutbox.enqueueSignupEmail({
          toEmail: email,
          signupUrl: this.#signupUrl(token.value),
          linkExpiresAt: request.expiresAt,
        });
      }
    });
  }

  #loginUrl(): string {
    const { dashboardOrigin, loginPath } = this.#settings;
    return `${dashboardOrigin}${loginPath}`;
  }

  #signupUrl(token: string): string {
    const { dashboardOrigin, signupCompletePath } = this.#settings;
    return `${dashboardOrigin}${signupCompletePath}#token=${encodeURIComponent(token)}`;
  }
}
