import { DomainError } from "@vetoflux/errors";

export const EMAIL_TEMPLATES = [
  "invite",
  "password_reset",
  "signup_continue",
  "signup_existing_account",
] as const;

export type EmailTemplateName = (typeof EMAIL_TEMPLATES)[number];

// An array lookup, not `raw in someObject`, so names like "__proto__" are never accepted.
function isEmailTemplateName(raw: string): raw is EmailTemplateName {
  return (EMAIL_TEMPLATES as readonly string[]).includes(raw);
}

export class EmailTemplate {
  readonly value: EmailTemplateName;

  private constructor(value: EmailTemplateName) {
    this.value = value;
  }

  static create(raw: string): EmailTemplate {
    if (!isEmailTemplateName(raw)) {
      throw new DomainError("VF_VALIDATION_FAILED", "Unknown email template.", {
        details: [{ field: "template", rule: "one_of" }],
      });
    }
    return new EmailTemplate(raw);
  }

  equals(other: EmailTemplate): boolean {
    return this.value === other.value;
  }
}
