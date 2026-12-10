import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  MemberProfile,
  MemberProfileRepository,
  MemberProfilesPage,
} from "../../../application/ports/repositories/member-profile.repository.port.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

interface MemberProfileRow {
  membershipId: string;
  userId: string;
  role: string;
  version: number;
  joinedAt: Date;
  email: string;
  displayName: string;
}

function toMemberProfile(row: MemberProfileRow): MemberProfile {
  try {
    return {
      membershipId: MembershipId.create(row.membershipId),
      userId: UserId.create(row.userId),
      email: EmailAddress.create(row.email),
      displayName: row.displayName,
      role: Role.create(row.role),
      version: row.version,
      joinedAt: row.joinedAt,
    };
  } catch (error) {
    // A stored row that breaks a domain rule is a server fault (500), not bad client input.
    throw new Error("A stored member profile is not valid.", { cause: error });
  }
}

/**
 * Reads members with their email and display name through the SECURITY DEFINER function
 * workspaces_member_profiles, because users rows are visible only to their owner (spec Q12).
 * The function returns rows only in that workspace's context and only to one of its members.
 */
export class PrismaMemberProfileRepository implements MemberProfileRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async list(workspaceId: WorkspaceId, page: MemberProfilesPage): Promise<MemberProfile[]> {
    const after = page.after?.value ?? null;
    const rows = await this.#tx.$queryRaw<MemberProfileRow[]>`
      SELECT membership_id::text AS "membershipId", user_id::text AS "userId", role, version,
             joined_at AS "joinedAt", email::text AS email, display_name AS "displayName"
      FROM workspaces_member_profiles(${workspaceId.value}::uuid)
      WHERE ${after}::uuid IS NULL OR membership_id > ${after}::uuid
      ORDER BY membership_id
      LIMIT ${page.limit}`;
    return rows.map(toMemberProfile);
  }

  async isMemberByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<boolean> {
    // email is citext in the function's result, so the comparison ignores case.
    const rows = await this.#tx.$queryRaw<{ found: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM workspaces_member_profiles(${workspaceId.value}::uuid)
        WHERE email = ${email.value}::citext
      ) AS found`;
    return rows[0]?.found === true;
  }
}
