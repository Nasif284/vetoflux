import { Membership } from "../../../domain/entities/membership.entity.ts";
import { ConfigChangeEntityTypes } from "../../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../../domain/enums/config-change-event-type.enum.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { IdGenerator } from "../../ports/services/id-generator.port.ts";
import type {
  RedeemInvite,
  RedeemInviteInput,
  RedeemInviteResult,
} from "../../ports/use-cases/invites/redeem-invite.use-case.port.ts";

export class RedeemInviteUseCase implements RedeemInvite {
  readonly #ids: IdGenerator;

  constructor(deps: { ids: IdGenerator }) {
    this.#ids = deps.ids;
  }

  async execute(input: RedeemInviteInput): Promise<RedeemInviteResult> {
    const { invite, userId, now, repositories } = input;
    invite.accept({ userId, userEmail: input.userEmail, now });
    const workspaceId = invite.workspaceId;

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
  }
}
