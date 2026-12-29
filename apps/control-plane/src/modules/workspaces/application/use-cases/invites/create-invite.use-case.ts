import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IClock } from "../../ports/services/clock.port.ts";
import type { IIdGenerator } from "../../ports/services/id-generator.port.ts";
import type { IOpaqueTokenFactory } from "../../ports/services/opaque-token-factory.port.ts";
import type { IUserDirectory } from "../../ports/services/user-directory.port.ts";
import type { IWorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ICreateInvite,
  ICreateInviteInput,
  ICreateInviteResult,
} from "../../ports/use-cases/invites/create-invite.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { ConfigChangeEventTypes } from "../../../domain/enums/config-change-event-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../../domain/enums/config-change-entity-type.enum.ts";
import { INVITE_ROLE_VALUES } from "../../../domain/enums/invite-role.enum.ts";
import { toCreateInviteResult } from "../../mappers/create-invite-result.mapper.ts";

export interface ICreateInviteSettings {
  dashboardOrigin: string;
  invitePath: string;
  inviteLimitPerHour: number;
}

const RATE_LIMIT_WINDOW_MILLISECONDS = 60 * 60 * 1000;

const STRING_FIELDS = ["id", "email", "expiresAt", "createdAt", "createdBy"] as const;

function idempotencyScope(workspaceId: WorkspaceId): string {
  return `POST /workspaces/${workspaceId.value}/invites`;
}

function isCreateInviteResult(value: unknown): value is ICreateInviteResult {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const fields = value as Record<string, unknown>;
  return (
    STRING_FIELDS.every((field) => typeof fields[field] === "string") &&
    (INVITE_ROLE_VALUES as readonly unknown[]).includes(fields.role)
  );
}

export class CreateInviteUseCase implements ICreateInvite {
  readonly #transaction: IWorkspacesTransaction;
  readonly #users: IUserDirectory;
  readonly #tokens: IOpaqueTokenFactory;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;
  readonly #settings: ICreateInviteSettings;

  constructor(deps: {
    transaction: IWorkspacesTransaction;
    users: IUserDirectory;
    tokens: IOpaqueTokenFactory;
    ids: IIdGenerator;
    clock: IClock;
    settings: ICreateInviteSettings;
  }) {
    this.#transaction = deps.transaction;
    this.#users = deps.users;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#settings = deps.settings;
  }

  async execute(input: ICreateInviteInput): Promise<ICreateInviteResult> {
    const email = EmailAddress.create(input.email);
    const role = InviteRole.create(input.role);
    const { workspaceId, userId } = input;

    const inviter = await this.#users.profileOf(userId);
    if (inviter === null) {
      throw WorkspacesErrors.accountGone();
    }

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const now = this.#clock.now();

      let claimedKeyId: string | null = null;
      if (input.idempotency !== undefined) {
        const claim = await repositories.idempotencyKeys.claim({
          userId,
          scope: idempotencyScope(workspaceId),
          key: input.idempotency.key,
          requestHash: input.idempotency.requestHash,
          now,
        });
        if (claim.status === "mismatch") {
          throw WorkspacesErrors.idempotencyKeyReused();
        }
        if (claim.status === "replay") {
          if (!isCreateInviteResult(claim.result)) {
            throw WorkspacesErrors.idempotencyResultUnreadable();
          }
          return claim.result;
        }
        claimedKeyId = claim.id;
      }

      const workspace = await repositories.workspaces.findById(workspaceId);
      if (workspace === null) {
        throw WorkspacesErrors.workspaceNotFound();
      }

      const since = new Date(now.getTime() - RATE_LIMIT_WINDOW_MILLISECONDS);
      const queued = await repositories.inviteEmails.countQueuedSince(workspaceId, since);
      if (queued >= this.#settings.inviteLimitPerHour) {
        throw WorkspacesErrors.inviteRateLimited();
      }

      if (await repositories.memberProfiles.isMemberByEmail(workspaceId, email)) {
        throw WorkspacesErrors.alreadyMember();
      }

      const open = await repositories.invites.findOpenByEmail(workspaceId, email);
      if (open !== null) {
        if (!open.isExpiredAt(now)) {
          throw WorkspacesErrors.openInviteExists();
        }
        await repositories.invites.remove(open);
      }

      const token = this.#tokens.create();
      const invite = Invite.issue({
        id: InviteId.create(this.#ids.newId()),
        workspaceId,
        email,
        role,
        tokenHash: token.hash,
        createdBy: userId,
        now,
      });
      await repositories.invites.add(invite);
      await repositories.inviteEmails.enqueueInviteEmail({
        workspaceId,
        toEmail: email,
        inviteUrl: this.#inviteUrl(token.value),
        workspaceName: workspace.name.value,
        inviterName: inviter.displayName,
        role: role.value,
        expiresAt: invite.expiresAt,
      });
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.MEMBERSHIP_INVITED,
        entityType: ConfigChangeEntityTypes.INVITE,
        entityId: invite.id.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: ["email", "role"],
        summary: "Member invited.",
        occurredAt: now,
      });

      const result = toCreateInviteResult(invite);
      if (claimedKeyId !== null) {
        await repositories.idempotencyKeys.complete(claimedKeyId, result);
      }
      return result;
    });
  }

  #inviteUrl(token: string): string {
    const { dashboardOrigin, invitePath } = this.#settings;
    return `${dashboardOrigin}${invitePath}#token=${encodeURIComponent(token)}`;
  }
}
