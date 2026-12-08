/** Lets a test hold one request open inside the app and release it on demand. */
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

  /** Called by the slow route: tells the test a request is inside, then waits for release(). */
  async pass(): Promise<void> {
    this.#notifyEntered();
    await this.#open;
  }

  /** Resolves once a request has reached the slow route. */
  whenEntered(): Promise<void> {
    return this.#entered;
  }

  release(): void {
    this.#release();
  }
}

/** The gate the slow fixture route waits on; tests call reset() before they use it. */
export const slowRouteGate = { current: new InFlightGate() };
