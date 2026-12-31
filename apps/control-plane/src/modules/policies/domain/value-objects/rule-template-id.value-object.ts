import { ErrorRules } from "@vetoflux/errors";
import { PoliciesErrors } from "../errors/policies.errors.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class RuleTemplateId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string, field = "templateId"): RuleTemplateId {
    if (!UUID_PATTERN.test(raw)) {
      throw PoliciesErrors.ruleInvalid(field, ErrorRules.UUID);
    }
    return new RuleTemplateId(raw.toLowerCase());
  }

  equals(other: RuleTemplateId): boolean {
    return this.value === other.value;
  }
}
