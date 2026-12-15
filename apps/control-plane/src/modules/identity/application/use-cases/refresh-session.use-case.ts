import { ErrorCodes, type DomainError } from "@vetoflux/errors";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import type { User } from "../../domain/entities/user.entity.ts";
import { RefreshTokenRotation } from "../../domain/services/refresh-token-rotation.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { AccessTokenSigner } from "../ports/services/access-token-signer.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { IssuedSession } from "../ports/use-cases/issue-session.use-case.port.ts";
import type {
  RefreshSession,
  RefreshSessionInput,
  RefreshSessionResult,
} from "../ports/use-cases/refresh-session.use-case.port.ts";

type RefusalCode = typeof ErrorCodes.UNAUTHENTICATED | typeof ErrorCodes.REFRESH_REUSED;

type Outcome =
  { kind: "rotated"; user: User; session: IssuedSession } | { kind: "refused"; code: RefusalCode };

const UNAUTHENTICATED = { kind: "refused", code: ErrorCodes.UNAUTHENTICATED } as const;

function refusal(code: RefusalCode): DomainError {
  return code === ErrorCodes.REFRESH_REUSED
    ? IdentityErrors.refreshReused()
    : IdentityErrors.signInAgain();
}

export class RefreshSessionUseCase implements RefreshSession {
  readonly #lookup: IdentityLookupRepository;
  readonly #transaction: IdentityTransaction;
  readonly #tokens: OpaqueTokenFactory;
  readonly #accessTokens: AccessTokenSigner;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;

  constructor(deps: {
    lookup: IdentityLookupRepository;
    transaction: IdentityTransaction;
    tokens: OpaqueTokenFactory;
    accessTokens: AccessTokenSigner;
    ids: IdGenerator;
    clock: Clock;
  }) {
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#tokens = deps.tokens;
    this.#accessTokens = deps.accessTokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: RefreshSessionInput): Promise<RefreshSessionResult> {
    if (input.refreshToken === null || input.refreshToken === "") {
      throw refusal(ErrorCodes.UNAUTHENTICATED);
    }
    const hash = this.#tokens.hashOf(input.refreshToken);
    const userId = await this.#lookup.findUserIdByRefreshTokenHash(hash);
    if (userId === null) {
      throw refusal(ErrorCodes.UNAUTHENTICATED);
    }

    // Returned, not thrown: the family revoke on reuse must commit (docs/specs/s4-sign-in.md §4).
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
    input: RefreshSessionInput,
    repositories: IdentityRepositories,
  ): Promise<Outcome> {
    const now = this.#clock.now();
    // Security: the lock makes a second refresh with this token wait, then count as reuse.
    const current = await repositories.refreshTokens.findByHashForUpdate(hash);
    if (current === null) {
      return UNAUTHENTICATED;
    }

    const decision = RefreshTokenRotation.decide(current, now);
    if (decision === "reused") {
      // Security: a replayed token means it may be stolen, so every session of this sign-in ends.
      await repositories.refreshTokens.revokeFamily(current.familyId, now);
      return { kind: "refused", code: ErrorCodes.REFRESH_REUSED };
    }
    if (decision === "expired") {
      return UNAUTHENTICATED;
    }
    // Loaded for the response body; a user deleted since sign-in gets no new session.
    const user = await repositories.users.findById(userId);
    if (user === null) {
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
