import type { IGrantableToolRepository } from "../../../../src/modules/agents/application/ports/repositories/grantable-tool.repository.port.ts";
import type { UpstreamId } from "../../../../src/modules/agents/domain/value-objects/upstream-id.value-object.ts";
import type { InMemoryAgentsStore } from "./in-memory-agents-store.ts";

export class InMemoryGrantableToolRepository implements IGrantableToolRepository {
  readonly #store: InMemoryAgentsStore;
  #failure: Error | null = null;
  readonly calls: { upstreamId: string; names: string[] }[] = [];

  constructor(store: InMemoryAgentsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  missingNames(upstreamId: UpstreamId, names: readonly string[]): Promise<string[]> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.calls.push({ upstreamId: upstreamId.value, names: [...names] });
    const present = new Set(
      this.#store.tools
        .filter((tool) => tool.upstreamId === upstreamId.value && !tool.archived)
        .map((tool) => tool.name),
    );
    return Promise.resolve(names.filter((name) => !present.has(name)));
  }
}
