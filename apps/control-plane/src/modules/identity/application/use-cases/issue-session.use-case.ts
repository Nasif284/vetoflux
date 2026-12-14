import { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import type { AccessTokenSigner } from "../ports/services/access-token-signer.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type {
  IssuedSession,
  IssueSession,
  IssueSessionInput,
} from "../ports/use-cases/issue-session.use-case.port.ts";

export class IssueSessionUseCase implements IssueSession {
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
    // Security: the refresh row is written before the access token is signed.
    await input.repositories.refreshTokens.add(refreshToken);
    const accessToken = await this.#accessTokens.sign({
      userId: input.userId,
      sessionFamilyId: familyId,
    });
    return {
      familyId,
      refreshToken: { value: opaque.value, expiresAt: refreshToken.expiresAt },
      accessToken: { token: accessToken.token, expiresAt: accessToken.expiresAt },
    };
  }
}
