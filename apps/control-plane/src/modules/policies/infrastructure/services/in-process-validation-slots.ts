import type {
  IValidationCaller,
  IValidationSlots,
} from "../../application/ports/services/validation-slots.port.ts";

export interface IValidationSlotLimits {
  perWorkspace: number;
  perUser: number;
  total: number;
}

/** Counts in memory, so each process has its own limits. */
export class InProcessValidationSlots implements IValidationSlots {
  readonly #limits: IValidationSlotLimits;
  readonly #running = new Set<IValidationCaller>();

  constructor(limits: IValidationSlotLimits) {
    this.#limits = limits;
  }

  acquire({ workspaceId, userId }: IValidationCaller): (() => void) | null {
    const inWorkspace = [...this.#running].filter((run) => run.workspaceId.equals(workspaceId));
    const ofUser = [...this.#running].filter((run) => run.userId.equals(userId));
    if (
      this.#running.size >= this.#limits.total ||
      inWorkspace.length >= this.#limits.perWorkspace ||
      ofUser.length >= this.#limits.perUser
    ) {
      return null;
    }
    // A new object for each run, so releasing twice cannot free another run's slot.
    const run = { workspaceId, userId };
    this.#running.add(run);
    return () => {
      this.#running.delete(run);
    };
  }
}
