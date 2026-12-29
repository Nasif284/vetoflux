import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";

/** Security: ask only for an email the caller proved, such as an invite token's own email. */
export interface IAccountDirectory {
  exists(email: EmailAddress): Promise<boolean>;
}
