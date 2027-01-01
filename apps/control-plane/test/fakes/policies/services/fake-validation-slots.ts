import type {
  IValidationCaller,
  IValidationSlots,
} from "../../../../src/modules/policies/application/ports/services/validation-slots.port.ts";

/** One validation at a time per workspace. */
export class FakeValidationSlots implements IValidationSlots {
  isFull = false;
  held: IValidationCaller[] = [];

  acquire(caller: IValidationCaller): (() => void) | null {
    const busy = this.held.some((entry) => entry.workspaceId.equals(caller.workspaceId));
    if (this.isFull || busy) {
      return null;
    }
    this.held.push(caller);
    return () => {
      this.held = this.held.filter((entry) => entry !== caller);
    };
  }
}
