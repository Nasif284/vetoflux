import { DomainError } from "@vetoflux/errors";
import type {
  Principal,
  RequestAuthenticator,
} from "../../../../src/shared/interface/http/guards/authentication.guard.ts";

export class FakeRequestAuthenticator implements RequestAuthenticator {
  readonly received: string[] = [];
  readonly #userIdByToken: ReadonlyMap<string, string>;

  constructor(userIdByToken: ReadonlyMap<string, string>) {
    this.#userIdByToken = userIdByToken;
  }

  authenticate(token: string): Promise<Principal> {
    this.received.push(token);
    const userId = this.#userIdByToken.get(token);
    if (userId === undefined) {
      return Promise.reject(new DomainError("VF_UNAUTHENTICATED", "Invalid token"));
    }
    return Promise.resolve({ userId });
  }
}
