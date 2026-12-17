import type {
  Principal,
  RequestAuthenticator,
} from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import type { AuthenticateAccessToken } from "../../../application/ports/use-cases/authenticate-access-token.use-case.port.ts";

export class IdentityRequestAuthenticator implements RequestAuthenticator {
  readonly #authenticate: AuthenticateAccessToken;

  constructor(authenticate: AuthenticateAccessToken) {
    this.#authenticate = authenticate;
  }

  async authenticate(token: string): Promise<Principal> {
    const user = await this.#authenticate.execute({ token });
    return { userId: user.userId.value };
  }
}
