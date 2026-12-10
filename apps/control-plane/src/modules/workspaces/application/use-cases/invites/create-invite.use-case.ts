import { DomainError } from "@vetoflux/errors";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { INVITE_ROLES, InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { IdGenerator } from "../../ports/services/id-generator.port.ts";
import type { OpaqueTokenFactory } from "../../ports/services/opaque-token-factory.port.ts";
import type { UserDirectory } from "../../ports/services/user-directory.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";

export interface CreateInviteInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `manage_members` action. */
  userId: UserId;
  email: string;
  role: string;
  ip: string | null;
  /** Present when the request carried an `Idempotency-Key` header. */
  idempotency?: { key: string; requestHash: Uint8Array };
}

/** Plain JSON, so it can be stored for an `Idempotency-Key` replay (spec §3.9). Never a token. */
export interface CreateInviteResult {
  /** The database UUID, without `inv_`. */
  id: string;
  email: string;
  role: "admin" | "approver" | "viewer";
  /** ISO 8601. */
  expiresAt: string;
  /** ISO 8601. */
  createdAt: string;
  /** The inviter's database UUID, without `usr_`. */
  createdBy: string;
}

export interface CreateInviteSettings {
  /** For example `https://app.vetoflux.dev`, without a trailing slash. */
  dashboardOrigin: string;
  /** For example `/invite` (spec Q7). */
  invitePath: string;
  /** Invite emails a workspace may queue per hour (spec Q11). */
  inviteLimitPerHour: number;
}

const RATE_LIMIT_WINDOW_MILLISECONDS = 60 * 60 * 1000;

const STRING_FIELDS = ["id", "email", "expiresAt", "createdAt", "createdBy"] as const;

// A key belongs to one user and one route, with the workspace for workspace routes (spec §3.9).
function idempotencyScope(workspaceId: WorkspaceId): string {
  return `POST /workspaces/${workspaceId.value}/invites`;
}

function toResult(invite: Invite): CreateInviteResult {
  return {
    id: invite.id.value,
    email: invite.email.value,
    role: invite.role.value,
    expiresAt: invite.expiresAt.toISOString(),
    createdAt: invite.createdAt.toISOString(),
    createdBy: invite.createdBy.value,
  };
}

function isCreateInviteResult(value: unknown): value is CreateInviteResult {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const fields = value as Record<string, unknown>;
  return (
    STRING_FIELDS.every((field) => typeof fields[field] === "string") &&
    (INVITE_ROLES as readonly unknown[]).includes(fields.role)
  );
}

export class CreateInvite {
  readonly #transaction: WorkspacesTransaction;
  readonly #users: UserDirectory;
  readonly #tokens: OpaqueTokenFactory;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #settings: CreateInviteSettings;

  constructor(deps: {
    transaction: WorkspacesTransaction;
    users: UserDirectory;
    tokens: OpaqueTokenFactory;
    ids: IdGenerator;
    clock: Clock;
    settings: CreateInviteSettings;
  }) {
    this.#transaction = deps.transaction;
    this.#users = deps.users;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#settings = deps.settings;
  }

  async execute(input: CreateInviteInput): Promise<CreateInviteResult> {
    // Checked before any I/O. `InviteRole` refuses "owner": an invite never hands over a workspace.
    const email = EmailAddress.create(input.email);
    const role = InviteRole.create(input.role);
    const { workspaceId, userId } = input;

    // Read before the transaction: identity opens its own transaction for the profile.
    const inviter = await this.#users.profileOf(userId);
    if (inviter === null) {
      throw new DomainError("VF_UNAUTHENTICATED", "Your account no longer exists.");
    }

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const now = this.#clock.now();

      // Claimed before any other write, so a concurrent request with the same key waits here.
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
          throw new DomainError(
            "VF_CONFLICT",
            "Idempotency-Key was used with a different request.",
          );
        }
        if (claim.status === "replay") {
          // Security: stored data is checked before it is returned, so a bad row fails closed.
          if (!isCreateInviteResult(claim.result)) {
            throw new DomainError("VF_INTERNAL", "A stored Idempotency-Key result is unreadable.");
          }
          return claim.result;
        }
        claimedKeyId = claim.id;
      }

      const workspace = await repositories.workspaces.findById(workspaceId);
      if (workspace === null) {
        throw new DomainError("VF_NOT_FOUND", "Workspace not found.");
      }

      // Security: limits invite spam sent through Vetoflux. Counted from the outbox, so
      // cancelling invites does not reset it (spec Q11). Two concurrent requests can each pass
      // this count; one extra email in that race is accepted for an abuse limit.
      const since = new Date(now.getTime() - RATE_LIMIT_WINDOW_MILLISECONDS);
      const queued = await repositories.inviteEmails.countQueuedSince(workspaceId, since);
      if (queued >= this.#settings.inviteLimitPerHour) {
        throw new DomainError(
          "VF_RATE_LIMITED",
          "This workspace has sent too many invites. Try again later.",
        );
      }

      if (await repositories.memberProfiles.isMemberByEmail(workspaceId, email)) {
        throw new DomainError("VF_CONFLICT", "This person is already a member of the workspace.");
      }

      // One open invite per email (Q10): an expired one is replaced, a live one is a conflict.
      const open = await repositories.invites.findOpenByEmail(workspaceId, email);
      if (open !== null) {
        if (!open.isExpiredAt(now)) {
          throw new DomainError("VF_CONFLICT", "An open invite for this email already exists.");
        }
        await repositories.invites.remove(open);
      }

      // Security: only the token's hash is stored; the token itself goes only into the
      // encrypted email payload and is never returned, logged or put in the event.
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
      // Security: the event goes to the audit ledger, so it carries ids and field names only,
      // never the invited address or the token.
      await repositories.configChanges.record({
        workspaceId,
        eventType: "membership.invited",
        entityType: "invite",
        entityId: invite.id.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: ["email", "role"],
        summary: "Member invited.",
        occurredAt: now,
      });

      const result = toResult(invite);
      if (claimedKeyId !== null) {
        await repositories.idempotencyKeys.complete(claimedKeyId, result);
      }
      return result;
    });
  }

  // Security: the token goes in the fragment, which browsers never send to a server, so it
  // stays out of access logs and Referer headers (spec Q7).
  #inviteUrl(token: string): string {
    const { dashboardOrigin, invitePath } = this.#settings;
    return `${dashboardOrigin}${invitePath}#token=${encodeURIComponent(token)}`;
  }
}
