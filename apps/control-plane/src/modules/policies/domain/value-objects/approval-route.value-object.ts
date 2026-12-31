import { ErrorRules } from "@vetoflux/errors";
import { PoliciesErrors } from "../errors/policies.errors.ts";

const ROUTE_PATTERN = /^[a-z0-9-]{2,40}$/;

export class ApprovalRoute {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string, field = "approvalRoute"): ApprovalRoute {
    if (!ROUTE_PATTERN.test(raw)) {
      throw PoliciesErrors.ruleInvalid(field, ErrorRules.PATTERN);
    }
    return new ApprovalRoute(raw);
  }

  equals(other: ApprovalRoute): boolean {
    return this.value === other.value;
  }
}
