import type {
  MembershipRepository,
  MyWorkspace,
  MyWorkspacesPage,
} from "../../../../src/modules/workspaces/application/ports/repositories/membership.repository.port.ts";
import type { Membership } from "../../../../src/modules/workspaces/domain/entities/membership.entity.ts";
import { Role } from "../../../../src/modules/workspaces/domain/value-objects/role.value-object.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { InMemoryWorkspacesStore } from "./in-memory-workspaces-store.ts";

export class InMemoryMembershipRepository implements MembershipRepository {
  readonly #store: InMemoryWorkspacesStore;
  // Roles given by `seedRole`, for tests that need a role but no full membership; treated as
  // belonging to an active workspace.
  readonly #seededRoles = new Map<string, Role>();
  #failure: Error | null = null;
  findRoleCalls = 0;

  constructor(store: InMemoryWorkspacesStore = new InMemoryWorkspacesStore()) {
    this.#store = store;
  }

  seedRole(workspaceId: string, userId: UserId, role: string): void {
    this.#seededRoles.set(this.#key(workspaceId, userId), Role.create(role));
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  findRole(workspaceId: string, userId: UserId): Promise<Role | null> {
    this.findRoleCalls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const seeded = this.#seededRoles.get(this.#key(workspaceId, userId));
    if (seeded !== undefined) {
      return Promise.resolve(seeded);
    }
    // Like the real query: the membership counts only while its workspace is active (Q14).
    const workspace = this.#store.workspaces.get(workspaceId);
    if (workspace?.isActive() !== true) {
      return Promise.resolve(null);
    }
    for (const membership of this.#store.memberships.values()) {
      if (membership.workspaceId.value === workspaceId && membership.userId.equals(userId)) {
        return Promise.resolve(membership.role);
      }
    }
    return Promise.resolve(null);
  }

  // Like the real query: the user's memberships joined to active workspaces, by workspace id.
  // Lower-case UUIDv7 strings sort in the same order as the uuid column.
  listForUser(userId: UserId, page: MyWorkspacesPage): Promise<MyWorkspace[]> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const found: MyWorkspace[] = [];
    for (const membership of this.#store.memberships.values()) {
      const workspace = this.#store.workspaces.get(membership.workspaceId.value);
      if (
        membership.userId.equals(userId) &&
        workspace?.isActive() === true &&
        (page.after === null || workspace.id.value > page.after.value)
      ) {
        found.push({ workspace, role: membership.role });
      }
    }
    found.sort((a, b) => (a.workspace.id.value < b.workspace.id.value ? -1 : 1));
    return Promise.resolve(found.slice(0, page.limit));
  }

  add(membership: Membership): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    if (this.#store.memberships.has(membership.id.value)) {
      return Promise.reject(new Error("Duplicate membership id"));
    }
    this.#store.memberships.set(membership.id.value, membership);
    return Promise.resolve();
  }

  #key(workspaceId: string, userId: UserId): string {
    return `${workspaceId}:${userId.value}`;
  }
}
