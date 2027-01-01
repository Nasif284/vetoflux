import { PoliciesErrors } from "../errors/policies.errors.ts";

const MAX_VERSION_NO = 2_147_483_647;

export class PolicyVersionNo {
  readonly value: number;

  private constructor(value: number) {
    this.value = value;
  }

  static create(raw: number): PolicyVersionNo {
    if (!Number.isInteger(raw) || raw < 1 || raw > MAX_VERSION_NO) {
      throw PoliciesErrors.versionNoInvalid();
    }
    return new PolicyVersionNo(raw);
  }

  get label(): string {
    return `v${String(this.value)}`;
  }

  equals(other: PolicyVersionNo): boolean {
    return this.value === other.value;
  }
}
