import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type {
  CheckAccountExists,
  CheckAccountExistsInput,
  CheckAccountExistsResult,
} from "../ports/use-cases/check-account-exists.use-case.port.ts";

export class CheckAccountExistsUseCase implements CheckAccountExists {
  readonly #lookup: IdentityLookupRepository;

  constructor(deps: { lookup: IdentityLookupRepository }) {
    this.#lookup = deps.lookup;
  }

  async execute(input: CheckAccountExistsInput): Promise<CheckAccountExistsResult> {
    const email = EmailAddress.create(input.email);
    const userId = await this.#lookup.findUserIdByEmail(email);
    return { exists: userId !== null };
  }
}
