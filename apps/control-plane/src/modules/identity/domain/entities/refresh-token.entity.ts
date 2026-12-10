import { DomainError } from "@vetoflux/errors";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";

export const REFRESH_TOKEN_LIFETIME_DAYS = 14;
// Security: an absolute cap per sign-in, so a stolen session cannot be kept alive forever by
// refreshing it. See docs/specs/s4-sign-in.md §12 Q7.
export const REFRESH_FAMILY_LIFETIME_DAYS = 30;
export const USER_AGENT_MAX_LENGTH = 500;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

interface RefreshTokenState {
  id: string;
  userId: UserId;
  tokenHash: TokenHash;
  familyId: string;
  familyExpiresAt: Date;
  expiresAt: Date;
  replacedById: string | null;
  revokedAt: Date | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
}

/** Every stored field, for loading a token back from storage. */
export type RestoreRefreshTokenInput = RefreshTokenState;

export interface IssueRefreshTokenInput {
  id: string;
  userId: UserId;
  tokenHash: TokenHash;
  familyId: string;
  familyExpiresAt: Date;
  ip: string | null;
  userAgent: string | null;
  now: Date;
}

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MILLISECONDS_PER_DAY);
}

// Cut by code points, so an emoji at the boundary is kept whole or dropped, never split.
function cutUserAgent(userAgent: string | null): string | null {
  if (userAgent === null) {
    return null;
  }
  return Array.from(userAgent).slice(0, USER_AGENT_MAX_LENGTH).join("");
}

export class RefreshToken {
  readonly #state: RefreshTokenState;

  private constructor(state: RefreshTokenState) {
    this.#state = state;
  }

  static familyExpiresAtFor(now: Date): Date {
    return addDays(now, REFRESH_FAMILY_LIFETIME_DAYS);
  }

  static issue(input: IssueRefreshTokenInput): RefreshToken {
    if (input.familyExpiresAt.getTime() <= input.now.getTime()) {
      throw new DomainError("VF_INTERNAL", "Cannot issue a refresh token into an expired family.");
    }
    const ownExpiry = addDays(input.now, REFRESH_TOKEN_LIFETIME_DAYS);
    const expiresAt =
      ownExpiry.getTime() < input.familyExpiresAt.getTime()
        ? ownExpiry
        : copyDate(input.familyExpiresAt);
    return new RefreshToken({
      id: input.id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      familyId: input.familyId,
      familyExpiresAt: copyDate(input.familyExpiresAt),
      expiresAt,
      replacedById: null,
      revokedAt: null,
      ip: input.ip,
      userAgent: cutUserAgent(input.userAgent),
      createdAt: copyDate(input.now),
    });
  }

  // Loads a stored token as it is: the expiry and user-agent rules apply when it is issued.
  static restore(input: RestoreRefreshTokenInput): RefreshToken {
    return new RefreshToken({
      ...input,
      familyExpiresAt: copyDate(input.familyExpiresAt),
      expiresAt: copyDate(input.expiresAt),
      revokedAt: copyDate(input.revokedAt),
      createdAt: copyDate(input.createdAt),
    });
  }

  get id(): string {
    return this.#state.id;
  }

  get userId(): UserId {
    return this.#state.userId;
  }

  get tokenHash(): TokenHash {
    return this.#state.tokenHash;
  }

  get familyId(): string {
    return this.#state.familyId;
  }

  get familyExpiresAt(): Date {
    return copyDate(this.#state.familyExpiresAt);
  }

  get expiresAt(): Date {
    return copyDate(this.#state.expiresAt);
  }

  get replacedById(): string | null {
    return this.#state.replacedById;
  }

  get revokedAt(): Date | null {
    return copyDate(this.#state.revokedAt);
  }

  get ip(): string | null {
    return this.#state.ip;
  }

  get userAgent(): string | null {
    return this.#state.userAgent;
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  // Security: a token is rotated at most once. A second rotation, or rotating a revoked token,
  // means reuse detection was skipped, so it is refused as a bug.
  markReplacedBy(id: string): void {
    if (this.#state.replacedById !== null || this.#state.revokedAt !== null) {
      throw new DomainError("VF_INTERNAL", "Refresh token was already replaced or revoked.");
    }
    if (id === this.#state.id) {
      throw new DomainError("VF_INTERNAL", "A refresh token cannot replace itself.");
    }
    this.#state.replacedById = id;
  }

  revoke(now: Date): void {
    if (this.#state.revokedAt === null) {
      this.#state.revokedAt = copyDate(now);
    }
  }
}
