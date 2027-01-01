import type {
  IValidationCaller,
  IValidationSlots,
} from "../../application/ports/services/validation-slots.port.ts";

export interface IValidationSlotLimits {
  perWorkspace: number;
  total: number;
}

/** Counts in memory, so each process has its own limits. */
export class InProcessValidationSlots implements IValidationSlots {
  readonly #limits: IValidationSlotLimits;
  readonly #running = new Set<Pick<IValidationCaller, "workspaceId">>();

  constructor(limits: IValidationSlotLimits) {
    this.#limits = limits;
  }

  acquire({ workspaceId }: IValidationCaller): (() => void) | null {
    const inWorkspace = [...this.#running].filter((run) => run.workspaceId.equals(workspaceId));
    if (
      this.#running.size >= this.#limits.total ||
      inWorkspace.length >= this.#limits.perWorkspace
    ) {
      return null;
    }
    // A new object for each run, so releasing twice cannot free another run's slot.
    const run = { workspaceId };
    this.#running.add(run);
    return () => {
      this.#running.delete(run);
    };
  }
}
