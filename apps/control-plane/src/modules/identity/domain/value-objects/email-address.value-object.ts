import { DomainError } from "@vetoflux/errors";

const MIN_LENGTH = 3;
const MAX_LENGTH = 254;
const WHITESPACE_OR_CONTROL = /[\s\p{Cc}]/u;
// Security: refuses display names, address lists, comments and quoted local parts, so the value is
// one bare mailbox and a mail library can never read it as several recipients.
const ADDRESS_SYNTAX = /[<>()[\],;:"\\]/;

export class EmailAddress {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): EmailAddress {
    const value = raw.trim();
    const parts = value.split("@");
    const isValid =
      value.length >= MIN_LENGTH &&
      value.length <= MAX_LENGTH &&
      parts.length === 2 &&
      parts.every((part) => part.length > 0) &&
      !WHITESPACE_OR_CONTROL.test(value) &&
      !ADDRESS_SYNTAX.test(value);
    if (!isValid) {
      // Security: the message never includes the submitted address.
      throw new DomainError("VF_VALIDATION_FAILED", "Email address is not valid.", {
        details: [{ field: "email", rule: "email" }],
      });
    }
    return new EmailAddress(value);
  }

  // Case-insensitive, like the citext column, so A@x.io and a@x.io are one account.
  equals(other: EmailAddress): boolean {
    return this.value.toLowerCase() === other.value.toLowerCase();
  }
}
