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

const MAX_TOKEN_LENGTH = 43;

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
    if (input.token.length === 0 || input.token.length > MAX_TOKEN_LENGTH) {
      throw invalidToken();
    }
    const tokenHash = this.#tokens.hashOf(input.token);
    const { userId } = input;

    const profile = await this.#users.profileOf(userId);
    if (profile === null) {
      throw WorkspacesErrors.accountGone();
    }

    return this.#transaction.asInviteToken(userId, tokenHash, async (repositories) => {
      const now = this.#clock.now();

      const invite = await repositories.invites.findByHashForUpdate(tokenHash);
      if (invite === null) {
        throw invalidToken();
      }
      invite.accept({ userId, userEmail: profile.email, now });

      const workspace = await repositories.workspaces.findById(invite.workspaceId);
      if (workspace === null || !workspace.isActive()) {
        throw invalidToken();
      }
      const workspaceId = workspace.id;

      const existing = await repositories.memberships.findByUser(workspaceId, userId);
      if (existing !== null) {
        await repositories.invites.save(invite);
        return { workspaceId: workspaceId.value, role: existing.role.value };
      }

      const membership = Membership.fromInvite({
        id: MembershipId.create(this.#ids.newId()),
        invite,
        userId,
        now,
      });
      // Security: order matters for RLS: membership while unaccepted, then the event once accepted.
      await repositories.memberships.add(membership);
      await repositories.invites.save(invite);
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
