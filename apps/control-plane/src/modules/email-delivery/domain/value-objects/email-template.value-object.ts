import { EmailDeliveryErrors } from "../errors/email-delivery.errors.ts";
import {
  EMAIL_TEMPLATE_VALUES,
  type EmailTemplateName,
} from "../../../../shared/domain/enums/email-template.enum.ts";

// An array lookup, not `raw in someObject`, so names like "__proto__" are never accepted.
function isEmailTemplateName(raw: string): raw is EmailTemplateName {
  return (EMAIL_TEMPLATE_VALUES as readonly string[]).includes(raw);
}

export class EmailTemplate {
  readonly value: EmailTemplateName;

  private constructor(value: EmailTemplateName) {
    this.value = value;
  }

  static create(raw: string): EmailTemplate {
    if (!isEmailTemplateName(raw)) {
      throw EmailDeliveryErrors.templateUnknown();
    }
    return new EmailTemplate(raw);
  }

  equals(other: EmailTemplate): boolean {
    return this.value === other.value;
  }
}
