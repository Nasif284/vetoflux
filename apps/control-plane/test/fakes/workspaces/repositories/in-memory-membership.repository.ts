import type {
  MembershipRepository,
  MyWorkspace,
  MyWorkspacesPage,
} from "../../../../src/modules/workspaces/application/ports/repositories/membership.repository.port.ts";
import { DomainError } from "@vetoflux/errors";
import { Membership } from "../../../../src/modules/workspaces/domain/entities/membership.entity.ts";
import { Role } from "../../../../src/modules/workspaces/domain/value-objects/role.value-object.ts";
import type { MembershipId } from "../../../../src/modules/workspaces/domain/value-objects/membership-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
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

  // Returns a copy, like a row read from the database: changing it does not change the store.
  findById(workspaceId: WorkspaceId, membershipId: MembershipId): Promise<Membership | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const stored = this.#store.memberships.get(membershipId.value);
    if (stored === undefined || !stored.workspaceId.equals(workspaceId)) {
      return Promise.resolve(null);
    }
    return Promise.resolve(copyOf(stored, stored.version));
  }

  findByUser(workspaceId: WorkspaceId, userId: UserId): Promise<Membership | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    for (const stored of this.#store.memberships.values()) {
      if (stored.workspaceId.equals(workspaceId) && stored.userId.equals(userId)) {
        return Promise.resolve(copyOf(stored, stored.version));
      }
    }
    return Promise.resolve(null);
  }

  countOwners(workspaceId: WorkspaceId): Promise<number> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    let count = 0;
    for (const membership of this.#store.memberships.values()) {
      if (membership.workspaceId.equals(workspaceId) && membership.role.value === "owner") {
        count += 1;
      }
    }
    return Promise.resolve(count);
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

  // Like `UPDATE … WHERE id = $1 AND version = $2`: stores a fresh entry (the store's rollback
  // copies maps, not entries) with the version bumped.
  save(membership: Membership): Promise<number> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const stored = this.#store.memberships.get(membership.id.value);
    if (stored === undefined || stored.version !== membership.version) {
      return Promise.reject(
        new DomainError("VF_VERSION_CONFLICT", "The membership was changed by someone else."),
      );
    }
    const newVersion = membership.version + 1;
    this.#store.memberships.set(membership.id.value, copyOf(membership, newVersion));
    return Promise.resolve(newVersion);
  }

  remove(membership: Membership): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.memberships.delete(membership.id.value);
    return Promise.resolve();
  }

    #key(workspaceId: string, userId: UserId): string {
    return `${workspaceId}:${userId.value}`;
  }
}

function copyOf(membership: Membership, version: number): Membership {
  return Membership.restore({
    id: membership.id,
    workspaceId: membership.workspaceId,
    userId: membership.userId,
    role: membership.role,
    invitedBy: membership.invitedBy,
    createdAt: membership.createdAt,
    updatedAt: membership.updatedAt,
    version,
  });
}
