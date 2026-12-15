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
import type { Pagination } from "../../../domain/value-objects/pagination.value-object.ts";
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

/** Reads member profiles through the definer function workspaces_member_profiles (Q12). */
export class PrismaMemberProfileRepository implements MemberProfileRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async list(workspaceId: WorkspaceId, pagination: Pagination): Promise<MemberProfilesPage> {
    // One after the other: a Prisma interactive transaction runs on a single connection.
    const rows = await this.#tx.$queryRaw<MemberProfileRow[]>`
      SELECT membership_id::text AS "membershipId", user_id::text AS "userId", role, version,
             joined_at AS "joinedAt", email::text AS email, display_name AS "displayName"
      FROM workspaces_member_profiles(${workspaceId.value}::uuid)
      ORDER BY membership_id
      LIMIT ${pagination.limit} OFFSET ${pagination.offset}`;
    const counts = await this.#tx.$queryRaw<{ total: bigint }[]>`
      SELECT count(*) AS total FROM workspaces_member_profiles(${workspaceId.value}::uuid)`;
    return { items: rows.map(toMemberProfile), totalItems: Number(counts[0]?.total ?? 0n) };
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
