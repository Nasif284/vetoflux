export interface IUsageOwner {
  readonly workspaceId: string;
  readonly agentId: string;
}

export interface IUsageLimits {
  readonly perAgent: number;
  readonly perWorkspace: number;
  readonly total: number;
}

/** Counts what is in use in this process, for each agent, each workspace and all of them. */
export class UsageLimit {
  readonly #limits: IUsageLimits;
  readonly #byAgent = new Map<string, number>();
  readonly #byWorkspace = new Map<string, number>();
  #total = 0;

  constructor(limits: IUsageLimits) {
    this.#limits = limits;
  }

  /** The function that gives the amount back, or null when it does not fit under every limit. */
  take(owner: IUsageOwner, amount = 1): (() => void) | null {
    const { workspaceId, agentId } = owner;
    const isOverLimit =
      this.#total + amount > this.#limits.total ||
      (this.#byWorkspace.get(workspaceId) ?? 0) + amount > this.#limits.perWorkspace ||
      (this.#byAgent.get(agentId) ?? 0) + amount > this.#limits.perAgent;
    return isOverLimit ? null : this.hold(owner, amount);
  }

  /** Counts the amount whether it fits or not; returns the function that gives it back. */
  hold({ workspaceId, agentId }: IUsageOwner, amount: number): () => void {
    const change = (by: number): void => {
      this.#total += by;
      add(this.#byWorkspace, workspaceId, by);
      add(this.#byAgent, agentId, by);
    };
    change(amount);
    let isGivenBack = false;
    return () => {
      if (!isGivenBack) {
        isGivenBack = true;
        change(-amount);
      }
    };
  }
}

function add(counts: Map<string, number>, key: string, by: number): void {
  const count = (counts.get(key) ?? 0) + by;
  if (count === 0) {
    counts.delete(key);
  } else {
    counts.set(key, count);
  }
}
