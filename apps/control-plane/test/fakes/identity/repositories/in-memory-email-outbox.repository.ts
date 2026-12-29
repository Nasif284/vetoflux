import type {
  IEmailOutboxRepository,
  IExistingAccountEmail,
  IPasswordResetEmail,
  ISignupEmail,
} from "../../../../src/modules/identity/application/ports/repositories/email-outbox.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";

export class InMemoryEmailOutboxRepository implements IEmailOutboxRepository {
  readonly #store: InMemoryIdentityStore;
  #failure: Error | null = null;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  enqueueSignupEmail(email: ISignupEmail): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.signupEmails.push(email);
    return Promise.resolve();
  }

  enqueueExistingAccountEmail(email: IExistingAccountEmail): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.existingAccountEmails.push(email);
    return Promise.resolve();
  }

  enqueuePasswordResetEmail(email: IPasswordResetEmail): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.passwordResetEmails.push(email);
    return Promise.resolve();
  }
}
