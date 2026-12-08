import { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import type { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { AccessTokenSigner } from "../ports/services/access-token-signer.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type { IdentityRepositories } from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";

export interface IssueSessionInput {
  userId: UserId;
  /** The user's state now, from the caller's loaded user; false gives a restricted session. */
  emailVerified: boolean;
  ip: string | null;
  userAgent: string | null;
  /** The caller's open transaction, so the new token row commits or rolls back with its work. */
  repositories: IdentityRepositories;
}

export interface IssuedSession {
  familyId: string;
  refreshToken: { value: string; expiresAt: Date };
  accessToken: { token: string; expiresAt: Date };
}

export class IssueSession {
  readonly #tokens: OpaqueTokenFactory;
  readonly #accessTokens: AccessTokenSigner;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;

  constructor(deps: {
    tokens: OpaqueTokenFactory;
    accessTokens: AccessTokenSigner;
    ids: IdGenerator;
    clock: Clock;
  }) {
    this.#tokens = deps.tokens;
    this.#accessTokens = deps.accessTokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: IssueSessionInput): Promise<IssuedSession> {
    const now = this.#clock.now();
    const opaque = this.#tokens.create();
    const familyId = this.#ids.newId();
    const refreshToken = RefreshToken.issue({
      id: this.#ids.newId(),
      userId: input.userId,
      tokenHash: opaque.hash,
      familyId,
      familyExpiresAt: RefreshToken.familyExpiresAtFor(now),
      ip: input.ip,
      userAgent: input.userAgent,
      now,
    });
    // Security: the row is written before the access token is signed, so no access token exists
    // for a session whose refresh row failed to insert.
    await input.repositories.refreshTokens.add(refreshToken);
    const accessToken = await this.#accessTokens.sign({
      userId: input.userId,
      sessionFamilyId: familyId,
      emailVerified: input.emailVerified,
    });
    return {
      familyId,
      refreshToken: { value: opaque.value, expiresAt: refreshToken.expiresAt },
      accessToken: { token: accessToken.token, expiresAt: accessToken.expiresAt },
    };
  }
}
