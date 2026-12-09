import type {
  EmailOutboxRepository,
  ExistingAccountEmail,
  SignupEmail,
  VerificationEmail,
} from "../../../../src/modules/identity/application/ports/repositories/email-outbox.repository.port.ts";
import type { InMemoryIdentityStore } from "./in-memory-identity-store.ts";

export class InMemoryEmailOutboxRepository implements EmailOutboxRepository {
  readonly #store: InMemoryIdentityStore;
  #failure: Error | null = null;

  constructor(store: InMemoryIdentityStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  enqueueVerificationEmail(email: VerificationEmail): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.emailOutbox.push(email);
    return Promise.resolve();
  }

  enqueueSignupEmail(email: SignupEmail): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.signupEmails.push(email);
    return Promise.resolve();
  }

  enqueueExistingAccountEmail(email: ExistingAccountEmail): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.existingAccountEmails.push(email);
    return Promise.resolve();
  }
}
