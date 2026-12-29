import type { ActionTokenPurpose } from "../value-objects/action-token-purpose.value-object.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { IdentityErrors } from "../errors/identity.errors.ts";

export const ACTION_TOKEN_LIFETIME_MINUTES = {
  password_reset: 30,
} as const;

const MILLISECONDS_PER_MINUTE = 60_000;

interface IActionTokenState {
  id: string;
  userId: UserId;
  purpose: ActionTokenPurpose;
  tokenHash: TokenHash;
  expiresAt: Date;
  usedAt: Date | null;
  requestedIp: string | null;
  createdAt: Date;
}

export type RestoreActionTokenInput = IActionTokenState;

export interface IIssueActionTokenInput {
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
  readonly #state: IActionTokenState;

  private constructor(state: IActionTokenState) {
    this.#state = state;
  }

  static issue(input: IIssueActionTokenInput): ActionToken {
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

  isUsableAt(purpose: ActionTokenPurpose, now: Date): boolean {
    return (
      this.#state.usedAt === null &&
      now.getTime() < this.#state.expiresAt.getTime() &&
      purpose.equals(this.#state.purpose)
    );
  }

  consume(purpose: ActionTokenPurpose, now: Date): void {
    if (!this.isUsableAt(purpose, now)) {
      throw IdentityErrors.linkInvalid();
    }
    this.#state.usedAt = copyDate(now);
  }
}
