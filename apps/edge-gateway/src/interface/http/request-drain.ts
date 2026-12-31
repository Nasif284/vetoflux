/** Counts open requests, so a stop can refuse new ones and wait for the rest. */
export class RequestDrain {
  #draining = false;
  #open = 0;
  #waiting: (() => void)[] = [];

  get isDraining(): boolean {
    return this.#draining;
  }

  begin(): void {
    this.#draining = true;
  }

  enter(): void {
    this.#open += 1;
  }

  leave(): void {
    this.#open -= 1;
    if (this.#open === 0) {
      const waiting = this.#waiting;
      this.#waiting = [];
      waiting.forEach((resolve) => {
        resolve();
      });
    }
  }

  /** Resolves when no request is open. */
  whenIdle(): Promise<void> {
    if (this.#open === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.#waiting.push(resolve);
    });
  }
}
