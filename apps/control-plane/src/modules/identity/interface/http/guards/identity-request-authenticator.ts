import type {
  Principal,
  RequestAuthenticator,
} from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import type { AuthenticateAccessToken } from "../../../application/use-cases/authenticate-access-token.use-case.ts";

/** Lets the global AuthenticationGuard check bearer tokens with AuthenticateAccessToken. */
export class IdentityRequestAuthenticator implements RequestAuthenticator {
  readonly #authenticate: AuthenticateAccessToken;

  constructor(authenticate: AuthenticateAccessToken) {
    this.#authenticate = authenticate;
  }

  async authenticate(token: string): Promise<Principal> {
    // A rejection (VF_UNAUTHENTICATED, VF_TOKEN_EXPIRED) is left for the guard to handle.
    const user = await this.#authenticate.execute({ token });
    return { userId: user.userId.value, emailVerified: user.emailVerified };
  }
}
