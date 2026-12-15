import type { Pagination } from "../../../../src/modules/workspaces/domain/value-objects/pagination.value-object.ts";
import type {
  MemberProfile,
  MemberProfileRepository,
  MemberProfilesPage,
} from "../../../../src/modules/workspaces/application/ports/repositories/member-profile.repository.port.ts";
import type { UserProfile } from "../../../../src/modules/workspaces/application/ports/services/user-directory.port.ts";
import type { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import type { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import { InMemoryWorkspacesStore } from "./in-memory-workspaces-store.ts";

// Joins memberships to `addProfile` profiles, like the definer function joins users.
export class InMemoryMemberProfileRepository implements MemberProfileRepository {
  readonly #store: InMemoryWorkspacesStore;
  readonly #profiles = new Map<string, UserProfile>();
  #failure: Error | null = null;

  constructor(store: InMemoryWorkspacesStore = new InMemoryWorkspacesStore()) {
    this.#store = store;
  }

  addProfile(profile: UserProfile): void {
    this.#profiles.set(profile.userId.value, profile);
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  // Lower-case UUIDv7 strings sort in the same order as the uuid column.
  list(workspaceId: WorkspaceId, pagination: Pagination): Promise<MemberProfilesPage> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const found: MemberProfile[] = [];
    for (const membership of this.#store.memberships.values()) {
      if (!membership.workspaceId.equals(workspaceId)) {
        continue;
      }
      const profile = this.#profiles.get(membership.userId.value);
      if (profile === undefined) {
        // The users foreign key makes this impossible in the database; here it is a test mistake.
        return Promise.reject(new Error("No profile added for a member"));
      }
      found.push({
        membershipId: membership.id,
        userId: membership.userId,
        email: profile.email,
        displayName: profile.displayName,
        role: membership.role,
        version: membership.version,
        joinedAt: membership.createdAt,
      });
    }
    found.sort((a, b) => (a.membershipId.value < b.membershipId.value ? -1 : 1));
    const end = pagination.offset + pagination.limit;
    return Promise.resolve({
      items: found.slice(pagination.offset, end),
      totalItems: found.length,
    });
  }

  isMemberByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<boolean> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    for (const membership of this.#store.memberships.values()) {
      if (!membership.workspaceId.equals(workspaceId)) {
        continue;
      }
      const profile = this.#profiles.get(membership.userId.value);
      if (profile === undefined) {
        return Promise.reject(new Error("No profile added for a member"));
      }
      if (profile.email.equals(email)) {
        return Promise.resolve(true);
      }
    }
    return Promise.resolve(false);
  }
}
