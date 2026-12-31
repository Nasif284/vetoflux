import type { DomainError } from "@vetoflux/errors";
import type {
  IKeyIndexEntry,
  IKeyIndexRepository,
} from "../../../src/application/ports/repositories/key-index.repository.port.ts";
import type { IHeldReads } from "./in-memory-config.repository.ts";

interface IHold {
  readonly arrive: () => void;
  readonly released: Promise<void>;
}

export class InMemoryKeyIndexRepository implements IKeyIndexRepository {
  /** The hash of every lookup, in hex. */
  readonly findCalls: string[] = [];
  readonly #entries = new Map<string, IKeyIndexEntry>();
  readonly #holds = new Set<IHold>();
  #failure: DomainError | null = null;

  set(keyHash: Uint8Array, entry: IKeyIndexEntry): void {
    this.#entries.set(hex(keyHash), entry);
  }

  remove(keyHash: Uint8Array): void {
    this.#entries.delete(hex(keyHash));
  }

  clear(): void {
    this.#entries.clear();
  }

  fail(error: DomainError): void {
    this.#failure = error;
  }

  recover(): void {
    this.#failure = null;
  }

  hold(): IHeldReads {
    let arrive = (): void => {};
    let open = (): void => {};
    const reached = new Promise<void>((resolve) => (arrive = resolve));
    const released = new Promise<void>((resolve) => (open = resolve));
    const held: IHold = { arrive, released };
    this.#holds.add(held);
    return {
      reached,
      release: () => {
        this.#holds.delete(held);
        open();
      },
    };
  }

  // The answer is fixed when the call starts, as for a read already sent to the store.
  async find(keyHash: Uint8Array): Promise<IKeyIndexEntry | null> {
    this.findCalls.push(hex(keyHash));
    const entry = this.#entries.get(hex(keyHash)) ?? null;
    const failure = this.#failure;
    for (const held of this.#holds) {
      held.arrive();
      await held.released;
    }
    if (failure !== null) {
      throw failure;
    }
    return entry;
  }
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}
