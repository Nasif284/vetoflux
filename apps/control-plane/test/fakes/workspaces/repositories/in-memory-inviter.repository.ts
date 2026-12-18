import type { InviterRepository } from "../../../../src/modules/workspaces/application/ports/repositories/inviter.repository.port.ts";
import type { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { InMemoryWorkspacesStore } from "./in-memory-workspaces-store.ts";

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

// Mirrors workspaces_held_invite_inviter_name: the name only while the inviter is a member.
export class InMemoryInviterRepository implements InviterRepository {
  readonly #store: InMemoryWorkspacesStore;
  readonly #names = new Map<string, string>();
  #held: TokenHash | null = null;
  #failure: Error | null = null;
  calls = 0;

  constructor(store: InMemoryWorkspacesStore) {
    this.#store = store;
  }

  addName(userId: UserId, displayName: string): void {
    this.#names.set(userId.value, displayName);
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  hold(tokenHash: TokenHash | null): void {
    this.#held = tokenHash;
  }

  displayNameOfHeldInvite(): Promise<string | null> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const held = this.#held;
    if (held === null) {
      return Promise.reject(new Error("no invite token in context"));
    }
    const invite = [...this.#store.invites.values()].find((candidate) =>
      sameBytes(candidate.tokenHash.toBytes(), held.toBytes()),
    );
    if (invite === undefined) {
      return Promise.resolve(null);
    }
    const isMember = [...this.#store.memberships.values()].some(
      (membership) =>
        membership.workspaceId.equals(invite.workspaceId) &&
        membership.userId.equals(invite.createdBy),
    );
    return Promise.resolve(isMember ? (this.#names.get(invite.createdBy.value) ?? null) : null);
  }
}
