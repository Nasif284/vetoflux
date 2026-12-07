import type { ActionTokenStore } from "./action-token-store.ts";
import type { EmailOutbox } from "./email-outbox.ts";
import type { RefreshTokenStore } from "./refresh-token-store.ts";
import type { UserStore } from "./user-store.ts";

/** The stores a unit of work hands out. They work only inside that unit of work. */
export interface IdentityStores {
  readonly users: UserStore;
  readonly refreshTokens: RefreshTokenStore;
  readonly actionTokens: ActionTokenStore;
  readonly outbox: EmailOutbox;
}

/**
 * One database transaction. Everything `work` writes is kept if it resolves, and nothing is
 * kept if it throws.
 *
 * `userId` is the signed-in user, or null before the user is known (sign-up, sign-in, refresh,
 * verify). The database adapter sets the row-level security context from it (spec §4.8): with
 * null, only the narrow lookups that find the user can see anything until one has run.
 */
export interface IdentityUnitOfWork {
  run<T>(userId: string | null, work: (stores: IdentityStores) => Promise<T>): Promise<T>;
}
