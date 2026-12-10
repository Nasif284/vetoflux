import { DomainError } from "@vetoflux/errors";
import type { ActionTokenPurpose } from "../value-objects/action-token-purpose.value-object.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";

export const ACTION_TOKEN_LIFETIME_MINUTES = {
  password_reset: 30,
} as const;

const MILLISECONDS_PER_MINUTE = 60_000;

interface ActionTokenState {
  id: string;
  userId: UserId;
  purpose: ActionTokenPurpose;
  tokenHash: TokenHash;
  expiresAt: Date;
  usedAt: Date | null;
  requestedIp: string | null;
  createdAt: Date;
}

/** Every stored field, for loading a token back from storage. */
export type RestoreActionTokenInput = ActionTokenState;

export interface IssueActionTokenInput {
  id: string;
  userId: UserId;
  purpose: ActionTokenPurpose;
  tokenHash: TokenHash;
  requestedIp: string | null;
  now: Date;
}

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

export class ActionToken {
  readonly #state: ActionTokenState;

  private constructor(state: ActionTokenState) {
    this.#state = state;
  }

  // The lifetime comes from the purpose, so no caller can issue a longer-lived token.
  static issue(input: IssueActionTokenInput): ActionToken {
    const lifetimeMinutes = ACTION_TOKEN_LIFETIME_MINUTES[input.purpose.value];
    return new ActionToken({
      id: input.id,
      userId: input.userId,
      purpose: input.purpose,
      tokenHash: input.tokenHash,
      expiresAt: new Date(input.now.getTime() + lifetimeMinutes * MILLISECONDS_PER_MINUTE),
      usedAt: null,
      requestedIp: input.requestedIp,
      createdAt: copyDate(input.now),
    });
  }

  // Loads a stored token as it is: the lifetime rule applies when it is issued.
  static restore(input: RestoreActionTokenInput): ActionToken {
    return new ActionToken({
      ...input,
      expiresAt: copyDate(input.expiresAt),
      usedAt: copyDate(input.usedAt),
      createdAt: copyDate(input.createdAt),
    });
  }

  get id(): string {
    return this.#state.id;
  }

  get userId(): UserId {
    return this.#state.userId;
  }

  get purpose(): ActionTokenPurpose {
    return this.#state.purpose;
  }

  get tokenHash(): TokenHash {
    return this.#state.tokenHash;
  }

  get expiresAt(): Date {
    return copyDate(this.#state.expiresAt);
  }

  get usedAt(): Date | null {
    return copyDate(this.#state.usedAt);
  }

  get requestedIp(): string | null {
    return this.#state.requestedIp;
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  consume(purpose: ActionTokenPurpose, now: Date): void {
    const isUsable =
      this.#state.usedAt === null &&
      now.getTime() < this.#state.expiresAt.getTime() &&
      purpose.equals(this.#state.purpose);
    if (!isUsable) {
      // Security: one message for every reason, so a caller cannot learn which rule failed.
      throw new DomainError("VF_TOKEN_INVALID", "The link is invalid or has expired.");
    }
    this.#state.usedAt = copyDate(now);
  }
}
