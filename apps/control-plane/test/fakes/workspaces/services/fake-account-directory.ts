import type { IAccountDirectory } from "../../../../src/modules/workspaces/application/ports/services/account-directory.port.ts";
import type { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";

export class FakeAccountDirectory implements IAccountDirectory {
  readonly asked: EmailAddress[] = [];
  readonly #accounts: EmailAddress[] = [];
  #failure: Error | null = null;

  add(email: EmailAddress): void {
    this.#accounts.push(email);
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  exists(email: EmailAddress): Promise<boolean> {
    this.asked.push(email);
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#accounts.some((account) => account.equals(email)));
  }
}
