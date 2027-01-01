import { ErrorRules } from "@vetoflux/errors";
import { PoliciesErrors } from "../errors/policies.errors.ts";
import { expressionCharacterProblem } from "../services/rule-text.ts";

// S2's limit, in UTF-8 bytes.
const MAX_BYTES = 4096;

export class RuleExpression {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string, field = "expression"): RuleExpression {
    if (raw.trim() === "" || Buffer.byteLength(raw, "utf8") > MAX_BYTES) {
      throw PoliciesErrors.ruleInvalid(field, ErrorRules.LENGTH);
    }
    const problem = expressionCharacterProblem(raw);
    if (problem !== null) {
      throw PoliciesErrors.ruleInvalid(field, problem);
    }
    return new RuleExpression(raw);
  }

  equals(other: RuleExpression): boolean {
    return this.value === other.value;
  }
}
