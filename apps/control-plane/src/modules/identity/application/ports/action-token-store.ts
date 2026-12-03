import type { ActionToken, ActionTokenPurpose } from "../../domain/action-token.ts";

/** One-time emailed tokens, inside one unit of work. */
export interface ActionTokenStore {
  insert(token: ActionToken): Promise<void>;

  /** Marks every unused token of this user and purpose as used, so only the newest link works. */
  invalidateOpen(userId: string, purpose: ActionTokenPurpose, now: Date): Promise<void>;

  /**
   * Finds a token by hash and purpose. The purpose is part of the lookup, so a token issued
   * for one purpose can never be spent on another.
   */
  findByHash(tokenHash: Uint8Array, purpose: ActionTokenPurpose): Promise<ActionToken | null>;

  /**
   * Saves `token.usedAt`, only if the stored token is still unused. Throws
   * `DomainError("VF_TOKEN_INVALID")` otherwise, so a token works once even when two requests
   * race to use it.
   */
  markUsed(token: ActionToken): Promise<void>;

  /** How many tokens of this purpose were made for the user at or after `since` (rate limit). */
  countSince(userId: string, purpose: ActionTokenPurpose, since: Date): Promise<number>;
}
