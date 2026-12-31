import { ErrorRules } from "@vetoflux/errors";
import { PoliciesErrors } from "../errors/policies.errors.ts";

const KEY_PATTERN = /^[a-z0-9-]{2,60}$/;

export class RuleKey {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string, field = "ruleKey"): RuleKey {
    if (!KEY_PATTERN.test(raw)) {
      throw PoliciesErrors.ruleInvalid(field, ErrorRules.PATTERN);
    }
    return new RuleKey(raw);
  }

  equals(other: RuleKey): boolean {
    return this.value === other.value;
  }
}
