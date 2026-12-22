import { IdentityErrors } from "../errors/identity.errors.ts";
import {
  ACTION_TOKEN_PURPOSE_VALUES,
  type ActionTokenPurposeName,
} from "../enums/action-token-purpose.enum.ts";

function isPurpose(raw: string): raw is ActionTokenPurposeName {
  return (ACTION_TOKEN_PURPOSE_VALUES as readonly string[]).includes(raw);
}

export class ActionTokenPurpose {
  readonly value: ActionTokenPurposeName;

  private constructor(value: ActionTokenPurposeName) {
    this.value = value;
  }

  static create(raw: string): ActionTokenPurpose {
    if (!isPurpose(raw)) {
      throw IdentityErrors.actionTokenPurposeUnknown();
    }
    return new ActionTokenPurpose(raw);
  }

  equals(other: ActionTokenPurpose): boolean {
    // TODO(docs/specs/completed/s4-sign-in.md Q20): restore wrong-purpose tests once a second purpose exists.
    const mine: string = this.value;
    return mine === other.value;
  }
}
