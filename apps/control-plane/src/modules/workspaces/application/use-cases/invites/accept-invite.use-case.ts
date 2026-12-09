import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { RoleName } from "../../../domain/value-objects/role.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { IdGenerator } from "../../ports/services/id-generator.port.ts";
import type { OpaqueTokenFactory } from "../../ports/services/opaque-token-factory.port.ts";
import type { UserDirectory } from "../../ports/services/user-directory.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";

export interface AcceptInviteInput {
  /** The signed-in caller; not yet a member of the workspace. */
  userId: UserId;
  /** The secret from the invite link. Never stored or logged. */
  token: string;
  ip: string | null;
}

export interface AcceptInviteResult {
  /** The database UUID, without `ws_`. */
  workspaceId: string;
  /** The caller's role in the workspace now: the invite's, or the one they already had (Q9). */
  role: RoleName;
}

// A 256-bit token is 43 base64url characters; anything longer cannot be one we issued.
const MAX_TOKEN_LENGTH = 43;

// Security: unknown, cancelled and used links, and links to an inactive workspace, all get this
// one answer, so the response reveals nothing about which case it was (Q9).
function invalidToken(): DomainError {
  return new DomainError("VF_TOKEN_INVALID", "This invite link is not valid.");
}

export class AcceptInvite {
  readonly #transaction: WorkspacesTransaction;
  readonly #users: UserDirectory;
  readonly #tokens: OpaqueTokenFactory;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;

  constructor(deps: {
    transaction: WorkspacesTransaction;
    users: UserDirectory;
    tokens: OpaqueTokenFactory;
    ids: IdGenerator;
    clock: Clock;
  }) {
    this.#transaction = deps.transaction;
    this.#users = deps.users;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: AcceptInviteInput): Promise<AcceptInviteResult> {
    // Checked before any I/O.
    if (input.token.length === 0 || input.token.length > MAX_TOKEN_LENGTH) {
      throw invalidToken();
    }
    const tokenHash = this.#tokens.hashOf(input.token);
    const { userId } = input;

    // Read before the transaction: identity opens its own transaction for the profile.
    const profile = await this.#users.profileOf(userId);
    if (profile === null) {
      throw new DomainError("VF_UNAUTHENTICATED", "Your account no longer exists.");
    }

    // Security: row-level security in this transaction shows only the invite with this token
    // hash, and the database refuses a membership that invite does not back (spec Q8).
    return this.#transaction.asInviteToken(userId, tokenHash, async (repositories) => {
      const now = this.#clock.now();

      // The row lock makes a second accept of the same link wait, then see it accepted.
      const invite = await repositories.invites.findByHashForUpdate(tokenHash);
      if (invite === null) {
        throw invalidToken();
      }
      // Refuses a used or expired invite, or one sent to another email address (Q5).
      invite.accept({ userId, userEmail: profile.email, now });

      const workspace = await repositories.workspaces.findById(invite.workspaceId);
      if (workspace === null || !workspace.isActive()) {
        throw invalidToken();
      }
      const workspaceId = workspace.id;

      // Q9: an existing member keeps their role; the invite is used up and nothing else changes.
      const existing = await repositories.memberships.findByUser(workspaceId, userId);
      if (existing !== null) {
        await repositories.invites.save(invite);
        return { workspaceId: workspaceId.value, role: existing.role.value };
      }

      // Security: the role and inviter come from the stored invite, never from the request.
      const membership = Membership.fromInvite({
        id: MembershipId.create(this.#ids.newId()),
        invite,
        userId,
        now,
      });
      // Order matters for row-level security (spec §3.5): the membership insert needs the invite
      // still unaccepted in the database, and the event insert needs it already accepted.
      await repositories.memberships.add(membership);
      await repositories.invites.save(invite);
      // Security: the event goes to the audit ledger, so it carries ids and field names only.
      await repositories.configChanges.record({
        workspaceId,
        eventType: "membership.added",
        entityType: "membership",
        entityId: membership.id.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: ["role"],
        summary: "Member joined from an invite.",
        occurredAt: now,
      });
      return { workspaceId: workspaceId.value, role: membership.role.value };
    });
  }
}
