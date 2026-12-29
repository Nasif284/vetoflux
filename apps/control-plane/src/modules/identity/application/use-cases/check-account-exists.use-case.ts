import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { IIdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type {
  ICheckAccountExists,
  ICheckAccountExistsInput,
  ICheckAccountExistsResult,
} from "../ports/use-cases/check-account-exists.use-case.port.ts";

export class CheckAccountExistsUseCase implements ICheckAccountExists {
  readonly #lookup: IIdentityLookupRepository;

  constructor(deps: { lookup: IIdentityLookupRepository }) {
    this.#lookup = deps.lookup;
  }

  async execute(input: ICheckAccountExistsInput): Promise<ICheckAccountExistsResult> {
    const email = EmailAddress.create(input.email);
    const userId = await this.#lookup.findUserIdByEmail(email);
    return { exists: userId !== null };
  }
}
