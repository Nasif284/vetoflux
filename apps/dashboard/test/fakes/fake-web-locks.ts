/**
 * In-memory Web Locks fake for cross-tab refresh coordination tests in jsdom.
 * Serializes lock acquisition per lock name across simulated tabs.
 */
export class FakeWebLocks {
  readonly #queues = new Map<string, Promise<void>>();
  requestCount = 0;

  async request<T>(name: string, callback: () => Promise<T> | T): Promise<T> {
    this.requestCount += 1;
    const previous = this.#queues.get(name) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.#queues.set(
      name,
      previous.then(() => current),
    );

    await previous;
    try {
      return await callback();
    } finally {
      release();
      if (this.#queues.get(name) === current) {
        this.#queues.delete(name);
      }
    }
  }
}
