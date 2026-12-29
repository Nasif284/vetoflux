import { ErrorCodes, type DomainError } from "@vetoflux/errors";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import type { User } from "../../domain/entities/user.entity.ts";
import { RefreshTokenRotation } from "../../domain/services/refresh-token-rotation.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IIdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { IAccessTokenSigner } from "../ports/services/access-token-signer.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  IIdentityRepositories,
  IIdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { IOpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { IIssuedSession } from "../ports/use-cases/issue-session.use-case.port.ts";
import type {
  IRefreshSession,
  IRefreshSessionInput,
  IRefreshSessionResult,
} from "../ports/use-cases/refresh-session.use-case.port.ts";

type RefusalCode = typeof ErrorCodes.UNAUTHENTICATED | typeof ErrorCodes.REFRESH_REUSED;

type Outcome =
  { kind: "rotated"; user: User; session: IIssuedSession } | { kind: "refused"; code: RefusalCode };

const UNAUTHENTICATED = { kind: "refused", code: ErrorCodes.UNAUTHENTICATED } as const;

function refusal(code: RefusalCode): DomainError {
  return code === ErrorCodes.REFRESH_REUSED
    ? IdentityErrors.refreshReused()
    : IdentityErrors.signInAgain();
}

export class RefreshSessionUseCase implements IRefreshSession {
  readonly #lookup: IIdentityLookupRepository;
  readonly #transaction: IIdentityTransaction;
  readonly #tokens: IOpaqueTokenFactory;
  readonly #accessTokens: IAccessTokenSigner;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;

  constructor(deps: {
    lookup: IIdentityLookupRepository;
    transaction: IIdentityTransaction;
    tokens: IOpaqueTokenFactory;
    accessTokens: IAccessTokenSigner;
    ids: IIdGenerator;
    clock: IClock;
  }) {
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#tokens = deps.tokens;
    this.#accessTokens = deps.accessTokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: IRefreshSessionInput): Promise<IRefreshSessionResult> {
    if (input.refreshToken === null || input.refreshToken === "") {
      throw refusal(ErrorCodes.UNAUTHENTICATED);
    }
    const hash = this.#tokens.hashOf(input.refreshToken);
    const userId = await this.#lookup.findUserIdByRefreshTokenHash(hash);
    if (userId === null) {
      throw refusal(ErrorCodes.UNAUTHENTICATED);
    }

    // Security: returned, not thrown, so the family revoke commits. See docs/specs/completed/s4-sign-in.md §4
    const outcome = await this.#transaction.asUser(userId, (repositories) =>
      this.#rotate(userId, hash, input, repositories),
    );
    if (outcome.kind === "refused") {
      throw refusal(outcome.code);
    }
    return { userId, user: outcome.user, session: outcome.session };
  }

  async #rotate(
    userId: UserId,
    hash: TokenHash,
    input: IRefreshSessionInput,
    repositories: IIdentityRepositories,
  ): Promise<Outcome> {
    // Security: the user row is locked first, like reset, so a refresh never outlives a reset.
    const user = await repositories.users.findByIdForUpdate(userId);
    if (user === null) {
      return UNAUTHENTICATED;
    }
    const now = this.#clock.now();
    const current = await repositories.refreshTokens.findByHashForUpdate(hash);
    if (current === null) {
      return UNAUTHENTICATED;
    }

    const decision = RefreshTokenRotation.decide(current, now);
    if (decision === "reused") {
      await repositories.refreshTokens.revokeFamily(current.familyId, now);
      return { kind: "refused", code: ErrorCodes.REFRESH_REUSED };
    }
    if (decision === "expired") {
      return UNAUTHENTICATED;
    }

    const opaque = this.#tokens.create();
    const next = RefreshToken.issue({
      id: this.#ids.newId(),
      userId,
      tokenHash: opaque.hash,
      familyId: current.familyId,
      familyExpiresAt: current.familyExpiresAt,
      ip: input.ip,
      userAgent: input.userAgent,
      now,
    });
    // The new row goes in first, because the old row's replaced_by_id refers to it.
    await repositories.refreshTokens.add(next);
    current.markReplacedBy(next.id);
    await repositories.refreshTokens.save(current);
    const accessToken = await this.#accessTokens.sign({
      userId,
      sessionFamilyId: current.familyId,
    });
    return {
      kind: "rotated",
      user,
      session: {
        familyId: current.familyId,
        refreshToken: { value: opaque.value, expiresAt: next.expiresAt },
        accessToken: { token: accessToken.token, expiresAt: accessToken.expiresAt },
      },
    };
  }
}
