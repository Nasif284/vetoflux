import type { Invite } from "../../../../src/modules/workspaces/domain/entities/invite.entity.ts";
import type {
  MyInvite,
  MyInviteRepository,
  MyInvitesPage,
} from "../../../../src/modules/workspaces/application/ports/repositories/my-invite.repository.port.ts";
import type { UserProfile } from "../../../../src/modules/workspaces/application/ports/services/user-directory.port.ts";
import type { InviteId } from "../../../../src/modules/workspaces/domain/value-objects/invite-id.value-object.ts";
import type { Pagination } from "../../../../src/modules/workspaces/domain/value-objects/pagination.value-object.ts";
import type { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { InMemoryWorkspacesStore } from "./in-memory-workspaces-store.ts";

// Mirrors workspaces_my_invites and workspaces_my_invite_token_hash: scoped to the caller's email.
export class InMemoryMyInviteRepository implements MyInviteRepository {
  readonly #store: InMemoryWorkspacesStore;
  readonly #clock: { now(): Date };
  readonly #profiles = new Map<string, UserProfile>();
  #callerId: UserId | null = null;
  #failure: Error | null = null;

  constructor(
    store: InMemoryWorkspacesStore = new InMemoryWorkspacesStore(),
    clock: { now(): Date } = { now: () => new Date() },
  ) {
    this.#store = store;
    this.#clock = clock;
  }

  addProfile(profile: UserProfile): void {
    this.#profiles.set(profile.userId.value, profile);
  }

  actAs(callerId: UserId | null): void {
    this.#callerId = callerId;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  list(pagination: Pagination): Promise<MyInvitesPage> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const caller = this.#caller();
    const now = this.#clock.now();
    const found: MyInvite[] = [];
    for (const invite of this.#store.invites.values()) {
      const workspace = this.#store.workspaces.get(invite.workspaceId.value);
      const listed =
        invite.email.equals(caller.email) &&
        !invite.isAccepted() &&
        !invite.isExpiredAt(now) &&
        workspace?.isActive() === true;
      if (!listed) {
        continue;
      }
      found.push({
        inviteId: invite.id,
        workspaceName: workspace.name.value,
        inviterDisplayName: this.#inviterIsMember(invite)
          ? (this.#profiles.get(invite.createdBy.value)?.displayName ?? null)
          : null,
        role: invite.role,
        expiresAt: invite.expiresAt,
      });
    }
    found.sort((a, b) => (a.inviteId.value < b.inviteId.value ? -1 : 1));
    const end = pagination.offset + pagination.limit;
    return Promise.resolve({
      items: found.slice(pagination.offset, end),
      totalItems: found.length,
    });
  }

  tokenHashFor(inviteId: InviteId): Promise<TokenHash | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const caller = this.#caller();
    const invite = this.#store.invites.get(inviteId.value);
    if (invite === undefined || !invite.email.equals(caller.email)) {
      return Promise.resolve(null);
    }
    const acceptedByCaller = invite.acceptedBy?.equals(caller.userId) === true;
    if (invite.isAccepted() && !acceptedByCaller) {
      return Promise.resolve(null);
    }
    return Promise.resolve(invite.tokenHash);
  }

  #caller(): UserProfile {
    if (this.#callerId === null) {
      throw new Error("My invites read without a caller");
    }
    const profile = this.#profiles.get(this.#callerId.value);
    if (profile === undefined) {
      throw new Error("No profile added for the caller");
    }
    return profile;
  }

  #inviterIsMember(invite: Invite): boolean {
    return [...this.#store.memberships.values()].some(
      (membership) =>
        membership.workspaceId.equals(invite.workspaceId) &&
        membership.userId.equals(invite.createdBy),
    );
  }
}
