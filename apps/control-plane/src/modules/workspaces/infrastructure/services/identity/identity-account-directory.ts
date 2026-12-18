import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { CheckAccountExists } from "../../../../identity/index.ts";
import type { AccountDirectory } from "../../../application/ports/services/account-directory.port.ts";

// Security: identity's errors are not caught, so a failed lookup never reads as "no account".
export class IdentityAccountDirectory implements AccountDirectory {
  readonly #checkAccountExists: CheckAccountExists;

  constructor(deps: { checkAccountExists: CheckAccountExists }) {
    this.#checkAccountExists = deps.checkAccountExists;
  }

  async exists(email: EmailAddress): Promise<boolean> {
    const { exists } = await this.#checkAccountExists.execute({ email: email.value });
    return exists;
  }
}
