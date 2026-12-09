import type { Membership } from "../../../domain/entities/membership.entity.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface MembershipRepository {
  /**
   * The user's role in the workspace (`workspaceId` is the database UUID, without `ws_`), or null
   * when the user is not a member of it (or RLS hides the row).
   */
  findRole(workspaceId: string, userId: UserId): Promise<Role | null>;

  /** Inserts a new membership. */
  add(membership: Membership): Promise<void>;
}
