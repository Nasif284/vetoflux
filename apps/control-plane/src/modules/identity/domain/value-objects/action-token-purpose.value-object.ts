import { DomainError } from "@vetoflux/errors";

const PURPOSES = ["password_reset"] as const;

export type ActionTokenPurposeValue = (typeof PURPOSES)[number];

function isPurpose(raw: string): raw is ActionTokenPurposeValue {
  return (PURPOSES as readonly string[]).includes(raw);
}

export class ActionTokenPurpose {
  readonly value: ActionTokenPurposeValue;

  private constructor(value: ActionTokenPurposeValue) {
    this.value = value;
  }

  static create(raw: string): ActionTokenPurpose {
    if (!isPurpose(raw)) {
      throw new DomainError("VF_VALIDATION_FAILED", "Unknown action token purpose.", {
        details: [{ field: "purpose", rule: "one_of" }],
      });
    }
    return new ActionTokenPurpose(raw);
  }

  equals(other: ActionTokenPurpose): boolean {
    // TODO(docs/specs/s4-sign-in.md Q20): restore wrong-purpose tests once a second purpose exists.
    const mine: string = this.value;
    return mine === other.value;
  }
}
