import type { MembershipRepository } from "../../../../src/modules/identity/application/ports/repositories/membership.repository.port.ts";
import { Role } from "../../../../src/modules/identity/domain/value-objects/role.value-object.ts";
import type { UserId } from "../../../../src/modules/identity/domain/value-objects/user-id.value-object.ts";

export class InMemoryMembershipRepository implements MembershipRepository {
  readonly #roles = new Map<string, Role>();
  #failure: Error | null = null;
  findRoleCalls = 0;

  add(workspaceId: string, userId: UserId, role: string): void {
    this.#roles.set(this.#key(workspaceId, userId), Role.create(role));
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  findRole(workspaceId: string, userId: UserId): Promise<Role | null> {
    this.findRoleCalls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#roles.get(this.#key(workspaceId, userId)) ?? null);
  }

  #key(workspaceId: string, userId: UserId): string {
    return `${workspaceId}:${userId.value}`;
  }
}
