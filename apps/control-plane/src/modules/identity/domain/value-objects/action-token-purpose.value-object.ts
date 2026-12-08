import { DomainError } from "@vetoflux/errors";

const PURPOSES = ["email_verify", "password_reset"] as const;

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
}
