import { IdentityErrors } from "../../../../src/modules/identity/domain/errors/identity.errors.ts";
import type {
  IPrincipal,
  IRequestAuthenticator,
} from "../../../../src/shared/interface/http/guards/authentication.guard.ts";

export class FakeRequestAuthenticator implements IRequestAuthenticator {
  readonly received: string[] = [];
  readonly #userIdByToken: ReadonlyMap<string, string>;

  constructor(userIdByToken: ReadonlyMap<string, string>) {
    this.#userIdByToken = userIdByToken;
  }

  authenticate(token: string): Promise<IPrincipal> {
    this.received.push(token);
    const userId = this.#userIdByToken.get(token);
    if (userId === undefined) {
      return Promise.reject(IdentityErrors.signInAgain());
    }
    return Promise.resolve({ userId });
  }
}
