import { PoliciesErrors } from "../errors/policies.errors.ts";
import { blockProblem } from "../services/rule-text.ts";

const MAX_CODE_POINTS = 1000;

export class ChangeNote {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): ChangeNote {
    const problem = blockProblem(raw, MAX_CODE_POINTS);
    if (problem !== null) {
      throw PoliciesErrors.changeNoteInvalid(problem);
    }
    return new ChangeNote(raw);
  }

  equals(other: ChangeNote): boolean {
    return this.value === other.value;
  }
}
