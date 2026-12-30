import type { IUpstreamSlots } from "../../../application/ports/services/upstream-slots.port.ts";

export class InProcessUpstreamSlots implements IUpstreamSlots {
  readonly #perAgent: number;
  readonly #total: number;
  readonly #openByAgent = new Map<string, number>();
  #open = 0;

  constructor({ perAgent, total }: { perAgent: number; total: number }) {
    this.#perAgent = perAgent;
    this.#total = total;
  }

  acquire(agentId: string): (() => void) | null {
    const openForAgent = this.#openByAgent.get(agentId) ?? 0;
    if (this.#open >= this.#total || openForAgent >= this.#perAgent) {
      return null;
    }
    this.#open += 1;
    this.#openByAgent.set(agentId, openForAgent + 1);
    let isReleased = false;
    return () => {
      if (!isReleased) {
        isReleased = true;
        this.#release(agentId);
      }
    };
  }

  #release(agentId: string): void {
    this.#open -= 1;
    const openForAgent = (this.#openByAgent.get(agentId) ?? 1) - 1;
    if (openForAgent === 0) {
      this.#openByAgent.delete(agentId);
    } else {
      this.#openByAgent.set(agentId, openForAgent);
    }
  }
}
