/** Lets a test wait for a call to a fake and keep it open. */
export class CallGate {
  #gate: Promise<void> = Promise.resolve();
  #onCall: (() => void)[] = [];

  /** Keeps later calls open until the returned function is called. */
  hold(): () => void {
    let release = (): void => undefined;
    this.#gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return release;
  }

  /** Resolves at the next call. */
  nextCall(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.#onCall.push(resolve);
    });
  }

  /** For the fake: reports the call, then waits while it is held. */
  pass(): Promise<void> {
    this.#onCall.splice(0).forEach((resolve) => {
      resolve();
    });
    return this.#gate;
  }
}
