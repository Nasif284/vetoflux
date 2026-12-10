import type {
  IdempotencyKeyClaim,
  IdempotencyKeyClaimInput,
  IdempotencyKeyRepository,
} from "../../../../src/modules/workspaces/application/ports/repositories/idempotency-key.repository.port.ts";
import type { InMemoryWorkspacesStore } from "./in-memory-workspaces-store.ts";

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

// Results are kept as JSON text, like the jsonb column, so a test proves the result survives
// JSON (no Date, bigint or entity slips through).
export class InMemoryIdempotencyKeyRepository implements IdempotencyKeyRepository {
  readonly #store: InMemoryWorkspacesStore;
  #nextId = 1;
  #failure: Error | null = null;

  constructor(store: InMemoryWorkspacesStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  /** Stores a result as `complete` would, for a test that needs an odd stored value. */
  seedCompleted(input: Omit<IdempotencyKeyClaimInput, "now">, result: unknown): void {
    const id = `idem-${String(this.#nextId++)}`;
    this.#store.idempotencyKeys.set(this.#key(input), {
      id,
      userId: input.userId.value,
      scope: input.scope,
      key: input.key,
      requestHash: new Uint8Array(input.requestHash),
      createdAt: new Date(0),
      resultJson: JSON.stringify(result),
    });
  }

  claim(input: IdempotencyKeyClaimInput): Promise<IdempotencyKeyClaim> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const existing = this.#store.idempotencyKeys.get(this.#key(input));
    if (existing === undefined) {
      const id = `idem-${String(this.#nextId++)}`;
      this.#store.idempotencyKeys.set(this.#key(input), {
        id,
        userId: input.userId.value,
        scope: input.scope,
        key: input.key,
        requestHash: new Uint8Array(input.requestHash),
        createdAt: new Date(input.now.getTime()),
        resultJson: null,
      });
      return Promise.resolve({ status: "new", id });
    }
    if (!sameBytes(existing.requestHash, input.requestHash)) {
      return Promise.resolve({ status: "mismatch" });
    }
    if (existing.resultJson === null) {
      // The real table makes a second request wait for the first; a fake cannot wait.
      return Promise.reject(new Error("Key claimed but not completed"));
    }
    return Promise.resolve({
      status: "replay",
      result: JSON.parse(existing.resultJson) as unknown,
    });
  }

  complete(id: string, result: object): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    for (const [mapKey, stored] of this.#store.idempotencyKeys) {
      if (stored.id === id) {
        this.#store.idempotencyKeys.set(mapKey, { ...stored, resultJson: JSON.stringify(result) });
        return Promise.resolve();
      }
    }
    return Promise.reject(new Error(`No claimed key ${id}`));
  }

  #key(input: { userId: { value: string }; scope: string; key: string }): string {
    return JSON.stringify([input.userId.value, input.scope, input.key]);
  }
}
