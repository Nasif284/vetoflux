import { DomainError } from "@vetoflux/errors";
import { requireInternal } from "./validation-error.ts";

/**
 * What a one-time emailed token is for. The table also allows `password_reset`; it is added
 * here with the password-reset task, so until then such a row is refused.
 */
export type ActionTokenPurpose = "email_verify";

/** How long each kind of token works (db doc: 24 hours for email verification). */
export const ACTION_TOKEN_TTL_MS: Readonly<Record<ActionTokenPurpose, number>> = Object.freeze({
  email_verify: 24 * 60 * 60 * 1000,
});

export type ActionTokenUsability = "ok" | "used" | "expired";

export interface ActionTokenState {
  id: string;
  userId: string;
  purpose: ActionTokenPurpose;
  /** SHA-256 of the emailed token. The token itself is never stored. */
  tokenHash: Uint8Array;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface IssueActionTokenInput {
  id: string;
  userId: string;
  purpose: ActionTokenPurpose;
  tokenHash: Uint8Array;
  now: Date;
}

const SHA256_BYTES = 32;

/**
 * A one-time token sent by email, such as an email verification link. It works once, until
 * it expires. Arrays and dates are copied in and out so no caller can change it in place.
 */
export class ActionToken {
  readonly #state: ActionTokenState;

  private constructor(state: ActionTokenState) {
    this.#state = state;
  }

  static issue(input: IssueActionTokenInput): ActionToken {
    const ttl = ttlFor(input.purpose);
    return ActionToken.build({
      id: input.id,
      userId: input.userId,
      purpose: input.purpose,
      tokenHash: input.tokenHash,
      expiresAt: new Date(input.now.getTime() + ttl),
      usedAt: null,
      createdAt: input.now,
    });
  }

  /** Rebuilds a stored token. A row that breaks an invariant is refused (fail closed). */
  static restore(state: ActionTokenState): ActionToken {
    ttlFor(state.purpose); // throws for a purpose this code does not know
    return ActionToken.build(state);
  }

  private static build(state: ActionTokenState): ActionToken {
    // These values come from our own code and database, not from the user, so a bad one is
    // a bug: report it as internal.
    requireInternal(state.id !== "", "action token id must not be empty");
    requireInternal(state.userId !== "", "action token user id must not be empty");
    requireInternal(state.tokenHash.length === SHA256_BYTES, "action token hash must be 32 bytes");

    return new ActionToken({
      id: state.id,
      userId: state.userId,
      purpose: state.purpose,
      tokenHash: state.tokenHash.slice(),
      expiresAt: new Date(state.expiresAt),
      usedAt: state.usedAt === null ? null : new Date(state.usedAt),
      createdAt: new Date(state.createdAt),
    });
  }

  get id(): string {
    return this.#state.id;
  }
  get userId(): string {
    return this.#state.userId;
  }
  get purpose(): ActionTokenPurpose {
    return this.#state.purpose;
  }
  get tokenHash(): Uint8Array {
    return this.#state.tokenHash.slice();
  }
  get expiresAt(): Date {
    return new Date(this.#state.expiresAt);
  }
  get usedAt(): Date | null {
    return this.#state.usedAt === null ? null : new Date(this.#state.usedAt);
  }
  get createdAt(): Date {
    return new Date(this.#state.createdAt);
  }

  /** `used` wins over `expired`. The token stops working at exactly `expiresAt`. */
  checkUsable(now: Date): ActionTokenUsability {
    if (this.#state.usedAt !== null) {
      return "used";
    }
    if (now.getTime() >= this.#state.expiresAt.getTime()) {
      return "expired";
    }
    return "ok";
  }

  /**
   * Uses the token up. Every refusal has the same code, VF_TOKEN_INVALID, so the API never
   * tells an attacker whether a token exists, was used, or expired.
   */
  markUsed(now: Date): void {
    if (this.checkUsable(now) !== "ok") {
      throw new DomainError("VF_TOKEN_INVALID", "token is invalid");
    }
    this.#state.usedAt = new Date(now);
  }
}

function ttlFor(purpose: ActionTokenPurpose): number {
  // Object.hasOwn: a purpose such as "toString" must not find an inherited value.
  if (!Object.hasOwn(ACTION_TOKEN_TTL_MS, purpose)) {
    throw new DomainError("VF_INTERNAL_ERROR", "unknown action token purpose");
  }
  return ACTION_TOKEN_TTL_MS[purpose];
}
