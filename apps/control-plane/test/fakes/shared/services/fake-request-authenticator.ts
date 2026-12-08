import { DomainError } from "@vetoflux/errors";
import type {
  Principal,
  RequestAuthenticator,
} from "../../../../src/shared/interface/http/guards/authentication.guard.ts";

export class FakeRequestAuthenticator implements RequestAuthenticator {
  readonly received: string[] = [];
  readonly #userIdByToken: ReadonlyMap<string, string>;
  readonly #unverifiedTokens: ReadonlySet<string>;

  /**
   * Every token in `userIdByToken` gives a VERIFIED principal, unless it is also listed in
   * `unverifiedTokens` (then the principal has emailVerified false).
   */
  constructor(
    userIdByToken: ReadonlyMap<string, string>,
    unverifiedTokens: ReadonlySet<string> = new Set(),
  ) {
    this.#userIdByToken = userIdByToken;
    this.#unverifiedTokens = unverifiedTokens;
  }

  authenticate(token: string): Promise<Principal> {
    this.received.push(token);
    const userId = this.#userIdByToken.get(token);
    if (userId === undefined) {
      return Promise.reject(new DomainError("VF_UNAUTHENTICATED", "Invalid token"));
    }
    return Promise.resolve({ userId, emailVerified: !this.#unverifiedTokens.has(token) });
  }
}
