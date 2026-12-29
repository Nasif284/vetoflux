import { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import type { IAccessTokenSigner } from "../ports/services/access-token-signer.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type { IOpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type {
  IIssuedSession,
  IIssueSession,
  IIssueSessionInput,
} from "../ports/use-cases/issue-session.use-case.port.ts";

export class IssueSessionUseCase implements IIssueSession {
  readonly #tokens: IOpaqueTokenFactory;
  readonly #accessTokens: IAccessTokenSigner;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;

  constructor(deps: {
    tokens: IOpaqueTokenFactory;
    accessTokens: IAccessTokenSigner;
    ids: IIdGenerator;
    clock: IClock;
  }) {
    this.#tokens = deps.tokens;
    this.#accessTokens = deps.accessTokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: IIssueSessionInput): Promise<IIssuedSession> {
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
