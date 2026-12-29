import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { ICheckAccountExists } from "../../../../identity/index.ts";
import type { IAccountDirectory } from "../../../application/ports/services/account-directory.port.ts";

// Security: identity's errors are not caught, so a failed lookup never reads as "no account".
export class IdentityAccountDirectory implements IAccountDirectory {
  readonly #checkAccountExists: ICheckAccountExists;

  constructor(deps: { checkAccountExists: ICheckAccountExists }) {
    this.#checkAccountExists = deps.checkAccountExists;
  }

  async exists(email: EmailAddress): Promise<boolean> {
    const { exists } = await this.#checkAccountExists.execute({ email: email.value });
    return exists;
  }
}
