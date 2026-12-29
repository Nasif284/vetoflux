import type {
  IInvitedAccount,
  IInvitedAccountRequest,
  IInvitedAccounts,
} from "../../../../src/modules/workspaces/application/ports/services/invited-accounts.port.ts";
import type { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { InMemoryWorkspacesStore } from "../repositories/in-memory-workspaces-store.ts";
import type { InMemoryWorkspacesTransaction } from "./in-memory-workspaces-transaction.ts";

export interface IFakeAccount {
  userId: UserId;
  email: EmailAddress;
  displayName: string;
  password: string;
}

const VERIFIED_AT = new Date("2026-12-09T08:30:00Z");
const SESSION_EXPIRES_AT = new Date("2026-12-31T00:00:00Z");

export class FakeInvitedAccounts implements IInvitedAccounts {
  readonly accounts: IFakeAccount[] = [];
  readonly #store: InMemoryWorkspacesStore;
  readonly #transaction: InMemoryWorkspacesTransaction;
  readonly #newUserIds: string[];
  #failBeforeJoin: Error | null = null;
  #failAfterJoin: Error | null = null;
  calls = 0;

  constructor(deps: {
    store: InMemoryWorkspacesStore;
    transaction: InMemoryWorkspacesTransaction;
    newUserIds: string[];
  }) {
    this.#store = deps.store;
    this.#transaction = deps.transaction;
    this.#newUserIds = [...deps.newUserIds];
  }

  failBeforeJoin(error: Error): void {
    this.#failBeforeJoin = error;
  }

  failAfterJoin(error: Error): void {
    this.#failAfterJoin = error;
  }

  async register<T>(request: IInvitedAccountRequest<T>): Promise<IInvitedAccount<T>> {
    this.calls += 1;
    if (this.#failBeforeJoin !== null) {
      throw this.#failBeforeJoin;
    }
    const next = this.#newUserIds.shift();
    if (next === undefined) {
      throw new Error("No user id left for the fake account");
    }
    const userId = UserId.create(next);
    const before = this.#store.snapshot();
    const account = {
      userId,
      email: request.email,
      displayName: request.displayName,
      password: request.password,
    };
    this.accounts.push(account);
    this.#transaction.openInviteSignUpScope(userId);
    try {
      const joined = await request.joinWorkspace(userId);
      if (this.#failAfterJoin !== null) {
        throw this.#failAfterJoin;
      }
      return {
        user: {
          userId: userId.value,
          email: request.email.value,
          displayName: request.displayName,
          emailVerifiedAt: VERIFIED_AT,
        },
        session: {
          refreshToken: { value: `refresh-${userId.value}`, expiresAt: SESSION_EXPIRES_AT },
          accessToken: { token: `access-${userId.value}`, expiresAt: SESSION_EXPIRES_AT },
        },
        joined,
      };
    } catch (error) {
      this.accounts.splice(this.accounts.indexOf(account), 1);
      this.#store.restore(before);
      throw error;
    } finally {
      this.#transaction.closeInviteSignUpScope();
    }
  }
}
