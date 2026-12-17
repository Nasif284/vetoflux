export class InFlightGate {
  #release: () => void = () => undefined;
  #notifyEntered: () => void = () => undefined;
  #entered: Promise<void>;
  #open: Promise<void>;

  constructor() {
    this.#entered = new Promise<void>((resolve) => {
      this.#notifyEntered = resolve;
    });
    this.#open = new Promise<void>((resolve) => {
      this.#release = resolve;
    });
  }

  async pass(): Promise<void> {
    this.#notifyEntered();
    await this.#open;
  }

  whenEntered(): Promise<void> {
    return this.#entered;
  }

  release(): void {
    this.#release();
  }
}

export const slowRouteGate = { current: new InFlightGate() };
