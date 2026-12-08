import { DomainError } from "@vetoflux/errors";
import { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import type { User } from "../../domain/entities/user.entity.ts";
import { RefreshTokenRotation } from "../../domain/services/refresh-token-rotation.ts";
import type { TokenHash } from "../../domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { AccessTokenSigner } from "../ports/services/access-token-signer.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { IssuedSession } from "./issue-session.use-case.ts";

export interface RefreshSessionInput {
  /** The refresh cookie's value; null when the request had no cookie. */
  refreshToken: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface RefreshSessionResult {
  userId: UserId;
  /** The user's current state, read during this rotation. */
  user: User;
  /** The same family as before, with a new refresh token and a new access token. */
  session: IssuedSession;
}

type Outcome =
  | { kind: "rotated"; user: User; session: IssuedSession }
  | { kind: "refused"; code: "VF_UNAUTHENTICATED" | "VF_REFRESH_REUSED" };

const UNAUTHENTICATED = { kind: "refused", code: "VF_UNAUTHENTICATED" } as const;

function refusal(code: "VF_UNAUTHENTICATED" | "VF_REFRESH_REUSED"): DomainError {
  return code === "VF_REFRESH_REUSED"
    ? new DomainError("VF_REFRESH_REUSED", "This session was ended. Please sign in again.")
    : new DomainError("VF_UNAUTHENTICATED", "Please sign in again.");
}

export class RefreshSession {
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
      throw refusal("VF_UNAUTHENTICATED");
    }
    const hash = this.#tokens.hashOf(input.refreshToken);
    const userId = await this.#lookup.findUserIdByRefreshTokenHash(hash);
    if (userId === null) {
      throw refusal("VF_UNAUTHENTICATED");
    }

    // A refusal is returned, not thrown, inside the transaction: the family revoke on reuse must
    // be committed, and a throw would roll it back. See docs/specs/s4-sign-in.md §4.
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
    // Security: the row stays locked until commit, so a second refresh with the same token waits
    // here and then sees it as replaced, which counts as reuse.
    const current = await repositories.refreshTokens.findByHashForUpdate(hash);
    if (current === null) {
      return UNAUTHENTICATED;
    }

    const decision = RefreshTokenRotation.decide(current, now);
    if (decision === "reused") {
      // Security: a replayed token means it may be stolen, so every session of this sign-in ends.
      await repositories.refreshTokens.revokeFamily(current.familyId, now);
      return { kind: "refused", code: "VF_REFRESH_REUSED" };
    }
    if (decision === "expired") {
      return UNAUTHENTICATED;
    }
    // Security: the claim comes from the user's state now, not from the old token, so a session
    // turns unrestricted on the first refresh after verifying (spec §3.10).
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
      emailVerified: user.isEmailVerified,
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
