import type { Pagination } from "../../../../src/modules/workspaces/domain/value-objects/pagination.value-object.ts";
import { Invite } from "../../../../src/modules/workspaces/domain/entities/invite.entity.ts";
import type {
  InviteRepository,
  InvitesPage,
} from "../../../../src/modules/workspaces/application/ports/repositories/invite.repository.port.ts";
import type { InviteId } from "../../../../src/modules/workspaces/domain/value-objects/invite-id.value-object.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import type { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import type { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import type { InMemoryWorkspacesStore } from "./in-memory-workspaces-store.ts";
import { WorkspacesErrors } from "../../../../src/modules/workspaces/domain/errors/workspaces.errors.ts";

export class InMemoryInviteRepository implements InviteRepository {
  readonly #store: InMemoryWorkspacesStore;
  #failure: Error | null = null;

  constructor(store: InMemoryWorkspacesStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  // Refuses a second open invite for one email, like the partial unique index.
  add(invite: Invite): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    if (this.#findOpen(invite.workspaceId, invite.email) !== null) {
      return Promise.reject(WorkspacesErrors.openInviteConflict());
    }
    this.#store.invites.set(invite.id.value, invite);
    return Promise.resolve();
  }

  findOpenByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<Invite | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#findOpen(workspaceId, email));
  }

  findByIdForUpdate(workspaceId: WorkspaceId, inviteId: InviteId): Promise<Invite | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const invite = this.#store.invites.get(inviteId.value);
    return Promise.resolve(
      invite !== undefined && invite.workspaceId.equals(workspaceId) ? invite : null,
    );
  }

  // Returns a copy like a database row, so a rollback undoes the accept.
  findByHashForUpdate(tokenHash: TokenHash): Promise<Invite | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const wanted = tokenHash.toBytes();
    for (const invite of this.#store.invites.values()) {
      const stored = invite.tokenHash.toBytes();
      if (
        stored.length === wanted.length &&
        stored.every((byte, index) => byte === wanted[index])
      ) {
        return Promise.resolve(copyOf(invite));
      }
    }
    return Promise.resolve(null);
  }

  // Stores a fresh entry, because the store's rollback copies maps, not entries.
  save(invite: Invite): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    if (!this.#store.invites.has(invite.id.value)) {
      return Promise.reject(new Error(`No invite ${invite.id.value}`));
    }
    this.#store.invites.set(invite.id.value, copyOf(invite));
    return Promise.resolve();
  }

  // Lower-case UUIDv7 strings sort in the same order as the uuid column.
  listOpen(workspaceId: WorkspaceId, pagination: Pagination): Promise<InvitesPage> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const found = [...this.#store.invites.values()].filter(
      (invite) => invite.workspaceId.equals(workspaceId) && !invite.isAccepted(),
    );
    found.sort((a, b) => (a.id.value < b.id.value ? -1 : 1));
    const end = pagination.offset + pagination.limit;
    return Promise.resolve({
      items: found.slice(pagination.offset, end),
      totalItems: found.length,
    });
  }

  remove(invite: Invite): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.invites.delete(invite.id.value);
    return Promise.resolve();
  }

  removeOpenCreatedBy(workspaceId: WorkspaceId, createdBy: UserId): Promise<InviteId[]> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const removed: InviteId[] = [];
    for (const invite of [...this.#store.invites.values()]) {
      if (
        invite.workspaceId.equals(workspaceId) &&
        invite.createdBy.equals(createdBy) &&
        !invite.isAccepted()
      ) {
        this.#store.invites.delete(invite.id.value);
        removed.push(invite.id);
      }
    }
    return Promise.resolve(removed);
  }

  #findOpen(workspaceId: WorkspaceId, email: EmailAddress): Invite | null {
    for (const invite of this.#store.invites.values()) {
      if (
        invite.workspaceId.equals(workspaceId) &&
        invite.email.equals(email) &&
        !invite.isAccepted()
      ) {
        return invite;
      }
    }
    return null;
  }
}

function copyOf(invite: Invite): Invite {
  return Invite.restore({
    id: invite.id,
    workspaceId: invite.workspaceId,
    email: invite.email,
    role: invite.role,
    tokenHash: invite.tokenHash,
    createdBy: invite.createdBy,
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    acceptedAt: invite.acceptedAt,
    acceptedBy: invite.acceptedBy,
  });
}
