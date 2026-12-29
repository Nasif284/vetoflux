import type {
  IPrincipal,
  IRequestAuthenticator,
} from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import type { IAuthenticateAccessToken } from "../../../application/ports/use-cases/authenticate-access-token.use-case.port.ts";

export class IdentityRequestAuthenticator implements IRequestAuthenticator {
  readonly #authenticate: IAuthenticateAccessToken;

  constructor(authenticate: IAuthenticateAccessToken) {
    this.#authenticate = authenticate;
  }

  async authenticate(token: string): Promise<IPrincipal> {
    const user = await this.#authenticate.execute({ token });
    return { userId: user.userId.value };
  }
}
