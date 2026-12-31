import { PoliciesErrors } from "../errors/policies.errors.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class PolicyVersionId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): PolicyVersionId {
    if (!UUID_PATTERN.test(raw)) {
      throw PoliciesErrors.versionIdInvalid();
    }
    return new PolicyVersionId(raw.toLowerCase());
  }

  equals(other: PolicyVersionId): boolean {
    return this.value === other.value;
  }
}
