import type {
  GrantableUpstream,
  GrantableUpstreamRepository,
} from "../../../../src/modules/agents/application/ports/repositories/grantable-upstream.repository.port.ts";
import type { UpstreamId } from "../../../../src/modules/agents/domain/value-objects/upstream-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import type { InMemoryAgentsStore } from "./in-memory-agents-store.ts";

export class InMemoryGrantableUpstreamRepository implements GrantableUpstreamRepository {
  readonly #store: InMemoryAgentsStore;
  #failure: Error | null = null;
  readonly lockedIds: string[] = [];

  constructor(store: InMemoryAgentsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  lockForGrant(
    workspaceId: WorkspaceId,
    upstreamId: UpstreamId,
  ): Promise<GrantableUpstream | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.lockedIds.push(upstreamId.value);
    // RLS hides other workspaces' rows; the function answers null for archived upstreams.
    const found = this.#store.upstreams.find(
      (upstream) =>
        upstream.id === upstreamId.value &&
        upstream.workspaceId === workspaceId.value &&
        !upstream.archived,
    );
    return Promise.resolve(found === undefined ? null : { kind: found.kind, name: found.name });
  }
}
