import { DomainError } from "@vetoflux/errors";
import type { ActionTokenStore } from "../../application/ports/action-token-store.ts";
import type { EmailOutbox, OutboxEmail } from "../../application/ports/email-outbox.ts";
import type {
  IdentityStores,
  IdentityUnitOfWork,
} from "../../application/ports/identity-unit-of-work.ts";
import type {
  NewRefreshToken,
  RefreshTokenStore,
} from "../../application/ports/refresh-token-store.ts";
import type { UserStore } from "../../application/ports/user-store.ts";
import {
  ActionToken,
  type ActionTokenPurpose,
  type ActionTokenState,
} from "../../domain/action-token.ts";
import type { Email } from "../../domain/email.ts";
import type { RefreshTokenRecord } from "../../domain/refresh-token.ts";
import { User, type UserState } from "../../domain/user.ts";

/** A refresh token as the fake stores it: what was inserted, plus what changes later. */
export type StoredRefreshToken = NewRefreshToken & {
  revokedAt: Date | null;
  replacedById: string | null;
};

interface Tables {
  users: Map<string, UserState>;
  refreshTokens: Map<string, StoredRefreshToken>;
  actionTokens: Map<string, ActionTokenState>;
  outbox: OutboxEmail[];
}

/**
 * The identity database in memory, for use-case tests. It behaves like the Postgres adapters
 * in the ways use cases rely on:
 * - a run that throws keeps nothing (each run works on a copy, committed only on success);
 * - runs happen one at a time, which stands in for `SELECT … FOR UPDATE` row locks;
 * - unique email (any letter case), optimistic `version` checks, one-time `markUsed`.
 *
 * It does not model row-level security: the RLS tests run against real Postgres (step 19).
 */
export class InMemoryIdentityDb implements IdentityUnitOfWork {
  #committed: Tables = emptyTables();
  // Each run waits for the one before it to finish, whether it succeeded or failed.
  #tail: Promise<void> = Promise.resolve();
  #enqueueFailure: Error | null = null;
  #openRuns = 0;

  /** How many units of work are open right now (a slow check must never run while one is). */
  get openRuns(): number {
    return this.#openRuns;
  }

  run<T>(userId: string | null, work: (stores: IdentityStores) => Promise<T>): Promise<T> {
    const result = this.#tail.then(() => this.#runNow(work));
    this.#tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /** The next `outbox.enqueue` throws `error`, to test that a failed email rolls back. */
  failNextEnqueue(error: Error): void {
    this.#enqueueFailure = error;
  }

  // Test hooks: committed state only, as copies.
  users(): User[] {
    return [...this.#committed.users.values()].map((state) => User.restore(state));
  }
  refreshTokens(): StoredRefreshToken[] {
    return [...this.#committed.refreshTokens.values()].map(copyRefreshToken);
  }
  actionTokens(): ActionToken[] {
    return [...this.#committed.actionTokens.values()].map((state) => ActionToken.restore(state));
  }
  outbox(): OutboxEmail[] {
    return [...this.#committed.outbox];
  }

  async #runNow<T>(work: (stores: IdentityStores) => Promise<T>): Promise<T> {
    const tables = copyTables(this.#committed);
    let open = true;
    this.#openRuns += 1;
    const ensureOpen = (): void => {
      if (!open) {
        throw new Error("a store was used after its unit of work ended");
      }
    };

    try {
      const value = await work({
        users: new FakeUserStore(tables, ensureOpen),
        refreshTokens: new FakeRefreshTokenStore(tables, ensureOpen),
        actionTokens: new FakeActionTokenStore(tables, ensureOpen),
        outbox: new FakeEmailOutbox(tables, ensureOpen, () => this.#takeEnqueueFailure()),
      });
      this.#committed = tables;
      return value;
    } finally {
      open = false;
      this.#openRuns -= 1;
    }
  }

  #takeEnqueueFailure(): Error | null {
    const failure = this.#enqueueFailure;
    this.#enqueueFailure = null;
    return failure;
  }
}

/**
 * Runs `step` and gives its result as a promise. A throw inside becomes a rejected promise,
 * the way a real database call fails, never a synchronous throw.
 */
function later<T>(step: () => T): Promise<T> {
  return Promise.resolve().then(step);
}

class FakeUserStore implements UserStore {
  constructor(
    private readonly tables: Tables,
    private readonly ensureOpen: () => void,
  ) {}

  findForLogin(email: Email): Promise<User | null> {
    return later(() => {
      this.ensureOpen();
      const state = [...this.tables.users.values()].find((user) => user.email.equals(email));
      return state === undefined ? null : User.restore(state);
    });
  }

  findById(id: string): Promise<User | null> {
    return later(() => {
      this.ensureOpen();
      const state = this.tables.users.get(id);
      return state === undefined ? null : User.restore(state);
    });
  }

  insert(user: User): Promise<void> {
    return later(() => {
      this.ensureOpen();
      if (this.tables.users.has(user.id)) {
        throw new Error("duplicate user id");
      }
      const emailTaken = [...this.tables.users.values()].some((stored) =>
        stored.email.equals(user.email),
      );
      if (emailTaken) {
        throw new DomainError("VF_CONFLICT", "email is taken");
      }
      this.tables.users.set(user.id, stateOfUser(user));
    });
  }

  update(user: User): Promise<void> {
    return later(() => {
      this.ensureOpen();
      const stored = this.tables.users.get(user.id);
      if (stored?.version !== user.version) {
        throw new DomainError("VF_CONFLICT", "user was changed by another request");
      }
      this.tables.users.set(user.id, { ...stateOfUser(user), version: user.version + 1 });
    });
  }
}

class FakeRefreshTokenStore implements RefreshTokenStore {
  constructor(
    private readonly tables: Tables,
    private readonly ensureOpen: () => void,
  ) {}

  findByHashForUpdate(tokenHash: Uint8Array): Promise<RefreshTokenRecord | null> {
    return later(() => {
      this.ensureOpen();
      const stored = [...this.tables.refreshTokens.values()].find((token) =>
        sameBytes(token.tokenHash, tokenHash),
      );
      if (stored === undefined) {
        return null;
      }
      return {
        id: stored.id,
        userId: stored.userId,
        familyId: stored.familyId,
        expiresAt: new Date(stored.expiresAt),
        revokedAt: copyOrNull(stored.revokedAt),
        replacedById: stored.replacedById,
      };
    });
  }

  insert(token: NewRefreshToken): Promise<void> {
    return later(() => {
      this.ensureOpen();
      const hashTaken = [...this.tables.refreshTokens.values()].some((stored) =>
        sameBytes(stored.tokenHash, token.tokenHash),
      );
      if (this.tables.refreshTokens.has(token.id) || hashTaken) {
        throw new Error("duplicate refresh token id or hash");
      }
      this.tables.refreshTokens.set(
        token.id,
        copyRefreshToken({ ...token, revokedAt: null, replacedById: null }),
      );
    });
  }

  markReplaced(id: string, replacedById: string): Promise<void> {
    return later(() => {
      this.ensureOpen();
      const stored = this.tables.refreshTokens.get(id);
      if (stored === undefined) {
        throw new Error("no such refresh token");
      }
      stored.replacedById = replacedById;
    });
  }

  revokeFamily(familyId: string, now: Date): Promise<void> {
    return later(() => {
      this.ensureOpen();
      for (const stored of this.tables.refreshTokens.values()) {
        if (stored.familyId === familyId && stored.revokedAt === null) {
          stored.revokedAt = new Date(now);
        }
      }
    });
  }
}

class FakeActionTokenStore implements ActionTokenStore {
  constructor(
    private readonly tables: Tables,
    private readonly ensureOpen: () => void,
  ) {}

  insert(token: ActionToken): Promise<void> {
    return later(() => {
      this.ensureOpen();
      const hashTaken = [...this.tables.actionTokens.values()].some((stored) =>
        sameBytes(stored.tokenHash, token.tokenHash),
      );
      if (this.tables.actionTokens.has(token.id) || hashTaken) {
        throw new Error("duplicate action token id or hash");
      }
      this.tables.actionTokens.set(token.id, stateOfActionToken(token));
    });
  }

  invalidateOpen(userId: string, purpose: ActionTokenPurpose, now: Date): Promise<void> {
    return later(() => {
      this.ensureOpen();
      for (const stored of this.tables.actionTokens.values()) {
        if (stored.userId === userId && hasPurpose(stored, purpose) && stored.usedAt === null) {
          stored.usedAt = new Date(now);
        }
      }
    });
  }

  findByHash(tokenHash: Uint8Array, purpose: ActionTokenPurpose): Promise<ActionToken | null> {
    return later(() => {
      this.ensureOpen();
      const stored = [...this.tables.actionTokens.values()].find(
        (token) => hasPurpose(token, purpose) && sameBytes(token.tokenHash, tokenHash),
      );
      return stored === undefined ? null : ActionToken.restore(stored);
    });
  }

  markUsed(token: ActionToken): Promise<void> {
    return later(() => {
      this.ensureOpen();
      const usedAt = token.usedAt;
      if (usedAt === null) {
        throw new Error("markUsed needs a token the caller has marked used");
      }
      const stored = this.tables.actionTokens.get(token.id);
      // Like `UPDATE … WHERE used_at IS NULL` touching no row: a token works once.
      if (stored === undefined || stored.usedAt !== null) {
        throw new DomainError("VF_TOKEN_INVALID", "token is invalid");
      }
      stored.usedAt = usedAt;
    });
  }

  countSince(userId: string, purpose: ActionTokenPurpose, since: Date): Promise<number> {
    return later(() => {
      this.ensureOpen();
      return [...this.tables.actionTokens.values()].filter(
        (token) =>
          token.userId === userId &&
          hasPurpose(token, purpose) &&
          token.createdAt.getTime() >= since.getTime(),
      ).length;
    });
  }
}

class FakeEmailOutbox implements EmailOutbox {
  constructor(
    private readonly tables: Tables,
    private readonly ensureOpen: () => void,
    private readonly takeFailure: () => Error | null,
  ) {}

  enqueue(email: OutboxEmail): Promise<void> {
    return later(() => {
      this.ensureOpen();
      const failure = this.takeFailure();
      if (failure !== null) {
        throw failure;
      }
      this.tables.outbox.push(email);
    });
  }
}

function hasPurpose(token: ActionTokenState, purpose: ActionTokenPurpose): boolean {
  // Only `email_verify` exists today, so lint sees this as always true. It is kept so that a
  // password-reset token can never be spent as an email-verify token once that purpose exists.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  return token.purpose === purpose;
}

function emptyTables(): Tables {
  return { users: new Map(), refreshTokens: new Map(), actionTokens: new Map(), outbox: [] };
}

function copyTables(tables: Tables): Tables {
  return {
    users: new Map([...tables.users].map(([id, state]) => [id, copyUserState(state)])),
    refreshTokens: new Map(
      [...tables.refreshTokens].map(([id, token]) => [id, copyRefreshToken(token)]),
    ),
    actionTokens: new Map(
      [...tables.actionTokens].map(([id, state]) => [id, copyActionTokenState(state)]),
    ),
    // Outbox emails are never changed after enqueue, so the array is copied but not its items.
    outbox: [...tables.outbox],
  };
}

function stateOfUser(user: User): UserState {
  // The getters already return copies of every Date.
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    passwordHash: user.passwordHash,
    hasExternalLogin: user.hasExternalLogin,
    emailVerifiedAt: user.emailVerifiedAt,
    securityStamp: user.securityStamp,
    failedLoginCount: user.failedLoginCount,
    lockedUntil: user.lockedUntil,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    version: user.version,
  };
}

function copyUserState(state: UserState): UserState {
  return stateOfUser(User.restore(state));
}

function stateOfActionToken(token: ActionToken): ActionTokenState {
  // The getters already return copies of the hash and every Date.
  return {
    id: token.id,
    userId: token.userId,
    purpose: token.purpose,
    tokenHash: token.tokenHash,
    expiresAt: token.expiresAt,
    usedAt: token.usedAt,
    createdAt: token.createdAt,
  };
}

function copyActionTokenState(state: ActionTokenState): ActionTokenState {
  return stateOfActionToken(ActionToken.restore(state));
}

function copyRefreshToken(token: StoredRefreshToken): StoredRefreshToken {
  return {
    ...token,
    tokenHash: token.tokenHash.slice(),
    expiresAt: new Date(token.expiresAt),
    createdAt: new Date(token.createdAt),
    revokedAt: copyOrNull(token.revokedAt),
  };
}

function copyOrNull(date: Date | null): Date | null {
  return date === null ? null : new Date(date);
}

// Not constant-time: this is test code. The real lookup happens in SQL by hash.
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}
