import { DomainError } from "@vetoflux/errors";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { IdGenerator } from "../../ports/services/id-generator.port.ts";
import type { OpaqueTokenFactory } from "../../ports/services/opaque-token-factory.port.ts";
import type { UserDirectory } from "../../ports/services/user-directory.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  AcceptInvite,
  AcceptInviteInput,
  AcceptInviteResult,
} from "../../ports/use-cases/invites/accept-invite.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { ConfigChangeEventTypes } from "../../../domain/enums/config-change-event-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../../domain/enums/config-change-entity-type.enum.ts";

// A 256-bit token is 43 base64url characters; anything longer cannot be one we issued.
const MAX_TOKEN_LENGTH = 43;

// Security: one answer for every bad or inactive link, so nothing about the case leaks (Q9).
function invalidToken(): DomainError {
  return WorkspacesErrors.inviteLinkInvalid();
}

export class AcceptInviteUseCase implements AcceptInvite {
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
      throw WorkspacesErrors.accountGone();
    }

    // Security: RLS shows only this token's invite and refuses a membership it does not back (Q8).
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
      // Order matters for RLS (§3.5): membership while unaccepted, then the event once accepted.
      await repositories.memberships.add(membership);
      await repositories.invites.save(invite);
      // Security: the event goes to the audit ledger, so it carries ids and field names only.
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.MEMBERSHIP_ADDED,
        entityType: ConfigChangeEntityTypes.MEMBERSHIP,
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
